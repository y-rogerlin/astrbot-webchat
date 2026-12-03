"""AstrBot web chat backend.

Runs an HTTP + WebSocket server for the browser and acts as a OneBot v11
reverse-WebSocket client for AstrBot's aiocqhttp adapter.
"""

from __future__ import annotations

import asyncio
import itertools
import json
import logging
import mimetypes
import os
import secrets
import time
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

from aiohttp import WSMsgType, web

from . import config
from .auth import Auth
from .onebot import OneBotClient
from .segments import (
    flatten_text,
    is_safe_image_name,
    normalize_message,
    to_onebot_segments,
)
from .store import Store

STATIC_DIR = Path(
    os.environ.get("STATIC_DIR", str(Path(__file__).resolve().parent / "static"))
)
log = logging.getLogger("webchat")

ALLOWED_IMAGE_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/bmp": ".bmp",
}
ALLOWED_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}
THEME_SLOTS = {"background", "bot_avatar", "user_avatar"}


class Hub:
    """Connected browser WebSockets."""

    def __init__(self) -> None:
        self.clients: set[web.WebSocketResponse] = set()

    async def add(self, ws: web.WebSocketResponse) -> None:
        self.clients.add(ws)

    async def remove(self, ws: web.WebSocketResponse) -> None:
        self.clients.discard(ws)

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        dead: list[web.WebSocketResponse] = []
        for ws in list(self.clients):
            if ws.closed:
                dead.append(ws)
                continue
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)


class AppContext:
    def __init__(self) -> None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        (config.DATA_DIR / "uploads").mkdir(parents=True, exist_ok=True)
        config.THEME_DIR.mkdir(parents=True, exist_ok=True)
        self.store = Store(config.DATA_DIR / "webchat.db")
        self.hub = Hub()
        self.auth = Auth(config.WEBCHAT_PASSWORD, config.DATA_DIR)
        self.onebot = OneBotClient(
            config.ONEBOT_WS_URL,
            config.SELF_ID,
            config.ONEBOT_ACCESS_TOKEN,
            self.handle_action,
            self.on_upstream_status,
        )
        self._id_seq = itertools.count(int(time.time() * 1000) % 1_000_000_000)
        self._typing_task: asyncio.Task[None] | None = None

    def next_message_id(self) -> int:
        value = next(self._id_seq)
        if value >= 2_000_000_000:
            self._id_seq = itertools.count(1_000_000_000)
            value = next(self._id_seq)
        return value

    async def on_upstream_status(self, connected: bool) -> None:
        log.info("AstrBot upstream %s", "connected" if connected else "disconnected")
        await self.hub.broadcast({"type": "status", "upstream": connected})

    async def init_payload(self) -> dict[str, Any]:
        return {
            "type": "init",
            "messages": await self.store.recent(200),
            "me": {"id": str(config.USER_ID), "name": config.USER_NAME},
            "bot": {"id": str(config.SELF_ID), "name": await self.bot_display_name()},
            "upstream": self.onebot.connected,
            "typing": False,
            "theme": await self.theme_payload(),
        }

    async def bot_display_name(self) -> str:
        values = await self.store.get_settings()
        return (values.get("bot.name") or "").strip() or config.BOT_NAME

    async def theme_payload(self) -> dict[str, str | None]:
        values = await self.store.get_settings()
        theme: dict[str, str | None] = {}
        for slot in ("background", "bot_avatar", "user_avatar"):
            name = values.get(f"theme.{slot}")
            theme[slot] = f"/theme/{name}" if name else None
        theme["bot_name"] = (values.get("bot.name") or "").strip() or config.BOT_NAME
        return theme

    async def broadcast_theme(self) -> None:
        await self.hub.broadcast(
            {"type": "theme", "theme": await self.theme_payload()}
        )

    async def set_typing(self, value: bool, timeout: float | None = None) -> None:
        if self._typing_task is not None:
            self._typing_task.cancel()
            self._typing_task = None
        await self.hub.broadcast({"type": "typing", "value": value})
        if value and timeout:
            self._typing_task = asyncio.create_task(
                self._typing_off_after(timeout), name="typing-off"
            )

    async def _typing_off_after(self, timeout: float) -> None:
        try:
            await asyncio.sleep(timeout)
            await self.hub.broadcast({"type": "typing", "value": False})
        except asyncio.CancelledError:
            raise

    async def handle_web_send(
        self, data: dict[str, Any], ws: web.WebSocketResponse
    ) -> None:
        raw_text = data.get("text")
        text = str(raw_text) if isinstance(raw_text, str) else ""
        text = text.strip()
        if len(text) > config.MAX_TEXT_LENGTH:
            await ws.send_json(
                {
                    "type": "error",
                    "message": f"消息太长，最多 {config.MAX_TEXT_LENGTH} 个字符",
                }
            )
            return

        raw_images = data.get("images")
        image_names: list[str] = []
        if isinstance(raw_images, list):
            for name in raw_images[:4]:
                name = str(name)
                if is_safe_image_name(name) and (config.DATA_DIR / "uploads" / name).is_file():
                    image_names.append(name)

        quote_id = str(data.get("quote_id") or "").strip()
        quote_message = None
        if quote_id:
            quote_message = await self.store.get_by_onebot_id(quote_id)
            if quote_message is None:
                quote_id = ""

        if not text and not image_names:
            await ws.send_json({"type": "error", "message": "不能发送空消息"})
            return

        ui_segments: list[dict[str, Any]] = []
        if quote_id:
            ui_segments.append(
                {
                    "type": "reply",
                    "id": quote_id,
                    "text": flatten_text(quote_message["segments"])
                    if quote_message
                    else "",
                    "sender": quote_message["sender"]["name"]
                    if quote_message
                    else "",
                }
            )
        if text:
            ui_segments.append({"type": "text", "text": text})
        for name in image_names:
            public_url = (
                f"{config.PUBLIC_BASE_URL}/media/{name}"
                f"?token={self.auth.media_token(name)}"
            )
            ui_segments.append(
                {
                    "type": "image",
                    "url": public_url,
                    "web_url": f"/uploads/{name}",
                    "alt": "图片",
                }
            )

        onebot_segments: list[dict[str, Any]] = []
        if quote_id:
            onebot_segments.append({"type": "reply", "data": {"id": quote_id}})
        if text:
            onebot_segments.append({"type": "text", "data": {"text": text}})
        for name in image_names:
            public_url = (
                f"{config.PUBLIC_BASE_URL}/media/{name}"
                f"?token={self.auth.media_token(name)}"
            )
            onebot_segments.append({"type": "image", "data": {"file": public_url}})

        message_id = self.next_message_id()
        event = {
            "post_type": "message",
            "message_type": "private",
            "sub_type": "friend",
            "time": int(time.time()),
            "self_id": config.SELF_ID,
            "user_id": config.USER_ID,
            "message_id": message_id,
            "message": onebot_segments,
            "raw_message": flatten_text(ui_segments),
            "font": 0,
            "sender": {
                "user_id": config.USER_ID,
                "nickname": config.USER_NAME,
                "card": "",
                "role": "member",
            },
            "to_me": True,
        }

        message = await self.store.add(
            direction="user",
            sender_id=str(config.USER_ID),
            sender_name=config.USER_NAME,
            segments=ui_segments,
            onebot_message_id=str(message_id),
            onebot_event=json.dumps(event, ensure_ascii=False),
            status="sending",
        )
        await self.hub.broadcast({"type": "message", "message": message})
        await self.set_typing(True, timeout=90)

        try:
            await self.onebot.send_event(event)
        except Exception:
            await self.store.update_status(message["id"], "failed")
            await self.hub.broadcast(
                {
                    "type": "message_status",
                    "id": message["id"],
                    "status": "failed",
                }
            )
            await self.set_typing(False)
            await ws.send_json(
                {
                    "type": "error",
                    "message": "AstrBot 未连接，消息发送失败；恢复后可点击红色感叹号重发",
                }
            )
            return

        await self.store.update_status(message["id"], "sent")
        await self.hub.broadcast(
            {"type": "message_status", "id": message["id"], "status": "sent"}
        )

    async def handle_web_retry(
        self, data: dict[str, Any], ws: web.WebSocketResponse
    ) -> None:
        try:
            local_id = int(data.get("id"))
        except (TypeError, ValueError):
            return
        message = await self.store.get_by_id(local_id)
        if (
            message is None
            or message["direction"] != "user"
            or message["status"] == "sent"
        ):
            return
        event = message.get("onebot_event")
        if not isinstance(event, dict):
            return

        await self.store.update_status(local_id, "sending")
        await self.hub.broadcast(
            {"type": "message_status", "id": local_id, "status": "sending"}
        )
        try:
            await self.onebot.send_event(event)
        except Exception:
            await self.store.update_status(local_id, "failed")
            await self.hub.broadcast(
                {"type": "message_status", "id": local_id, "status": "failed"}
            )
            await ws.send_json(
                {"type": "error", "message": "AstrBot 仍未连接，重发失败"}
            )
            return
        await self.store.update_status(local_id, "sent")
        await self.hub.broadcast(
            {"type": "message_status", "id": local_id, "status": "sent"}
        )

    async def handle_action(
        self, action: str, params: dict[str, Any]
    ) -> Any:
        if action in ("send_private_msg", "send_msg"):
            if action == "send_msg" and params.get("message_type") == "group":
                log.info("Ignoring group send_msg from AstrBot")
                return {"message_id": self.next_message_id()}

            segments = normalize_message(params.get("message"))
            if not segments:
                await self.set_typing(False)
                return {"message_id": self.next_message_id()}
            self.localize_images(segments)

            for segment in segments:
                if segment.get("type") == "reply" and segment.get("id"):
                    quoted = await self.store.get_by_onebot_id(str(segment["id"]))
                    if quoted is not None:
                        segment["text"] = flatten_text(quoted["segments"])
                        segment["sender"] = quoted["sender"]["name"]

            message_id = self.next_message_id()
            message = await self.store.add(
                direction="bot",
                sender_id=str(config.SELF_ID),
                sender_name=await self.bot_display_name(),
                segments=segments,
                onebot_message_id=str(message_id),
                onebot_event=None,
                status="sent",
            )
            await self.hub.broadcast({"type": "message", "message": message})
            await self.set_typing(False)
            return {"message_id": message_id}

        if action in ("send_private_forward_msg", "send_group_forward_msg"):
            nodes: list[dict[str, Any]] = []
            raw_messages = params.get("messages")
            if isinstance(raw_messages, list):
                for node in raw_messages:
                    if not isinstance(node, dict):
                        continue
                    node_data = (
                        node.get("data")
                        if isinstance(node.get("data"), dict)
                        else node
                    )
                    node_segments = normalize_message(node_data.get("content"))
                    self.localize_images(node_segments)
                    nodes.append(
                        {
                            "name": str(
                                node_data.get("nickname")
                                or node_data.get("name")
                                or node_data.get("user_id")
                                or "消息"
                            ),
                            "segments": node_segments,
                        }
                    )
            segments = [
                {"type": "forward", "title": "聊天记录", "nodes": nodes}
            ]
            message_id = self.next_message_id()
            message = await self.store.add(
                direction="bot",
                sender_id=str(config.SELF_ID),
                sender_name=await self.bot_display_name(),
                segments=segments,
                onebot_message_id=str(message_id),
                onebot_event=None,
                status="sent",
            )
            await self.hub.broadcast({"type": "message", "message": message})
            await self.set_typing(False)
            return {"message_id": message_id}

        if action == "get_msg":
            message_id = str(params.get("message_id") or "")
            quoted = await self.store.get_by_onebot_id(message_id)
            if quoted is None:
                raise ValueError(f"message {message_id} not found")
            return self._build_event(quoted)

        if action == "get_login_info":
            return {
                "user_id": config.SELF_ID,
                "nickname": await self.bot_display_name(),
            }

        if action == "get_status":
            return {
                "online": self.onebot.connected,
                "good": self.onebot.connected,
            }

        if action == "get_version_info":
            return {
                "app_name": "webchat-onebot",
                "app_version": "1.0.0",
                "protocol_version": "v11",
            }

        if action == "get_friend_list":
            return [
                {
                    "user_id": config.USER_ID,
                    "nickname": config.USER_NAME,
                    "remark": config.USER_NAME,
                }
            ]

        if action == "get_group_list":
            return []

        if action == "get_group_info":
            return {
                "group_id": int(params.get("group_id") or 0),
                "group_name": "WebChat",
                "member_count": 1,
                "max_member_count": 1,
            }

        if action in ("get_stranger_info", "get_group_member_info"):
            return {
                "user_id": int(params.get("user_id") or config.USER_ID),
                "nickname": config.USER_NAME,
                "nick": config.USER_NAME,
                "card": "",
                "sex": "unknown",
                "age": 0,
                "role": "member",
            }

        if action == "can_send_image":
            return {"yes": True}

        if action == "can_send_record":
            return {"yes": False}

        if action == "get_forward_msg":
            return {"messages": []}

        if action in ("get_cookies", "get_csrf_token"):
            return {}

        if action in ("set_msg_emoji_like", "send_like", "set_input_status"):
            return {}

        log.info("Unhandled OneBot action: %s params=%s", action, params)
        return {}

    @staticmethod
    def localize_images(segments: list[dict[str, Any]]) -> None:
        """Map AstrBot container paths to a safe, authenticated media route."""
        root = config.ASTRBOT_DATA_DIR.resolve()
        prefix = config.ASTRBOT_DATA_PREFIX
        for segment in segments:
            if segment.get("type") != "image" or segment.get("web_url"):
                continue
            raw = str(segment.get("path") or "")
            if not raw:
                source = str(segment.get("url") or segment.get("file") or "")
                if source.startswith("file://"):
                    raw = unquote(urlparse(source).path)
                elif source.startswith("/"):
                    raw = source
            if not raw:
                continue
            raw = unquote(raw)
            relative = ""
            if raw.startswith(prefix + "/"):
                relative = raw[len(prefix) + 1 :]
            elif raw.startswith(str(config.ASTRBOT_DATA_DIR) + "/"):
                relative = raw[len(str(config.ASTRBOT_DATA_DIR)) + 1 :]
            if not relative:
                continue
            candidate = (root / relative).resolve()
            try:
                candidate.relative_to(root)
            except ValueError:
                continue
            if candidate.suffix.lower() not in ALLOWED_IMAGE_SUFFIXES:
                continue
            if not candidate.is_file():
                continue
            segment["web_url"] = "/astrbot-media/" + relative.replace("\\", "/")

    @staticmethod
    def _build_event(message: dict[str, Any]) -> dict[str, Any]:
        stored = message.get("onebot_event")
        if isinstance(stored, dict):
            return stored
        is_bot = message["direction"] == "bot"
        try:
            message_id = int(message.get("onebot_message_id") or message["id"])
        except (TypeError, ValueError):
            message_id = int(message["id"])
        user_id = config.SELF_ID if is_bot else config.USER_ID
        return {
            "post_type": "message",
            "message_type": "private",
            "sub_type": "friend",
            "time": int(message["time"]),
            "self_id": config.SELF_ID,
            "user_id": user_id,
            "message_id": message_id,
            "message": to_onebot_segments(message["segments"]),
            "raw_message": flatten_text(message["segments"]),
            "font": 0,
            "sender": {
                "user_id": user_id,
                "nickname": config.BOT_NAME if is_bot else config.USER_NAME,
                "card": "",
                "role": "member",
            },
            "to_me": not is_bot,
        }


@web.middleware
async def security_headers(
    request: web.Request, handler: Any
) -> web.StreamResponse:
    response = await handler(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    if request.path == "/" or request.path.startswith("/static/"):
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; "
            "img-src 'self' data: http: https:; "
            "style-src 'self' 'unsafe-inline'; "
            "script-src 'self'; "
            "connect-src 'self' ws: wss:; "
            "font-src 'self' data:;",
        )
    return response


def _ctx(request: web.Request) -> AppContext:
    return request.app["ctx"]


async def index(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(
        STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"}
    )


async def health(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    return web.json_response({"ok": True, "upstream": ctx.onebot.connected})


async def login(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    ip = request.remote or "unknown"
    if not ctx.auth.allow_attempt(ip):
        return web.json_response(
            {"ok": False, "error": "尝试次数过多，请 10 分钟后再试"},
            status=429,
            headers={"Retry-After": "600"},
        )
    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    password = str(data.get("password") or "") if isinstance(data, dict) else ""
    if not ctx.auth.check_password(password):
        return web.json_response({"ok": False, "error": "密码错误"}, status=403)
    ctx.auth.reset_attempts(ip)
    response = web.json_response({"ok": True})
    response.set_cookie(
        ctx.auth.COOKIE,
        ctx.auth.issue(),
        max_age=ctx.auth.ttl,
        httponly=True,
        samesite="Lax",
        path="/",
    )
    return response


async def logout(request: web.Request) -> web.StreamResponse:
    response = web.json_response({"ok": True})
    response.del_cookie(_ctx(request).auth.COOKIE, path="/")
    return response


async def me(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"authenticated": False})
    return web.json_response(
        {
            "authenticated": True,
            "me": {"id": str(config.USER_ID), "name": config.USER_NAME},
            "bot": {"id": str(config.SELF_ID), "name": await ctx.bot_display_name()},
            "upstream": ctx.onebot.connected,
            "theme": await ctx.theme_payload(),
        }
    )


async def upload(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    if not request.content_type.startswith("multipart/"):
        return web.json_response({"ok": False, "error": "需要上传文件"}, status=400)

    reader = await request.multipart()
    while True:
        part = await reader.next()
        if part is None:
            break
        if part.name != "file":
            continue

        content_type = (part.headers.get("Content-Type") or "").split(";")[0].lower()
        suffix = ALLOWED_IMAGE_TYPES.get(content_type, "")
        if not suffix:
            suffix = Path(part.filename or "").suffix.lower()
            if suffix == ".jpeg":
                suffix = ".jpg"
            if suffix not in ALLOWED_IMAGE_SUFFIXES:
                return web.json_response(
                    {"ok": False, "error": "仅支持 png/jpg/gif/webp/bmp 图片"},
                    status=415,
                )
        name = secrets.token_hex(16) + suffix
        target = config.DATA_DIR / "uploads" / name
        size = 0
        try:
            with target.open("wb") as handle:
                while True:
                    chunk = await part.read_chunk(64 * 1024)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > config.MAX_UPLOAD_MB * 1024 * 1024:
                        handle.close()
                        target.unlink(missing_ok=True)
                        return web.json_response(
                            {"ok": False, "error": "图片太大"},
                            status=413,
                        )
                    handle.write(chunk)
        except Exception:
            target.unlink(missing_ok=True)
            raise
        if size == 0:
            target.unlink(missing_ok=True)
            return web.json_response({"ok": False, "error": "空文件"}, status=400)
        return web.json_response(
            {"ok": True, "name": name, "url": f"/uploads/{name}"}
        )

    return web.json_response({"ok": False, "error": "没有找到文件"}, status=400)


async def theme_file(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.Response(status=401)
    name = request.match_info.get("name", "")
    if not is_safe_image_name(name):
        return web.Response(status=404)
    path = config.THEME_DIR / name
    if not path.is_file():
        return web.Response(status=404)
    return web.FileResponse(
        path, headers={"Cache-Control": "private, max-age=86400"}
    )


async def set_bot_name(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        data = await request.json()
    except Exception:
        data = {}
    name = " ".join(str(data.get("name") or "").split()) if isinstance(data, dict) else ""
    if not name or len(name) > 20:
        return web.json_response(
            {"ok": False, "error": "名称需为 1-20 个字符"}, status=400
        )
    await ctx.store.set_setting("bot.name", name)
    await ctx.broadcast_theme()
    return web.json_response({"ok": True, "theme": await ctx.theme_payload()})


async def get_theme(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    return web.json_response({"ok": True, "theme": await ctx.theme_payload()})


async def upload_theme(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    slot = request.query.get("slot", "")
    if slot not in THEME_SLOTS:
        return web.json_response({"ok": False, "error": "未知的设置项"}, status=400)
    if not request.content_type.startswith("multipart/"):
        return web.json_response({"ok": False, "error": "需要上传文件"}, status=400)

    reader = await request.multipart()
    while True:
        part = await reader.next()
        if part is None:
            break
        if part.name != "file":
            continue

        content_type = (part.headers.get("Content-Type") or "").split(";")[0].lower()
        suffix = ALLOWED_IMAGE_TYPES.get(content_type, "")
        if not suffix:
            suffix = Path(part.filename or "").suffix.lower()
            if suffix == ".jpeg":
                suffix = ".jpg"
            if suffix not in ALLOWED_IMAGE_SUFFIXES:
                return web.json_response(
                    {"ok": False, "error": "仅支持 png/jpg/gif/webp/bmp 图片"},
                    status=415,
                )
        name = secrets.token_hex(16) + suffix
        target = config.THEME_DIR / name
        size = 0
        too_large = False
        try:
            with target.open("wb") as handle:
                while True:
                    chunk = await part.read_chunk(64 * 1024)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > config.MAX_UPLOAD_MB * 1024 * 1024:
                        too_large = True
                        break
                    handle.write(chunk)
        except Exception:
            target.unlink(missing_ok=True)
            raise
        if too_large:
            target.unlink(missing_ok=True)
            return web.json_response(
                {"ok": False, "error": "图片太大"}, status=413
            )
        if size == 0:
            target.unlink(missing_ok=True)
            return web.json_response({"ok": False, "error": "空文件"}, status=400)

        old = (await ctx.store.get_settings()).get(f"theme.{slot}")
        await ctx.store.set_setting(f"theme.{slot}", name)
        if old:
            (config.THEME_DIR / old).unlink(missing_ok=True)
        await ctx.broadcast_theme()
        return web.json_response({"ok": True, "theme": await ctx.theme_payload()})

    return web.json_response({"ok": False, "error": "没有找到文件"}, status=400)


async def reset_theme(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        data = await request.json()
    except Exception:
        data = {}
    slot = str(data.get("slot") or "") if isinstance(data, dict) else ""
    if slot not in THEME_SLOTS:
        return web.json_response({"ok": False, "error": "未知的设置项"}, status=400)
    old = (await ctx.store.get_settings()).get(f"theme.{slot}")
    await ctx.store.delete_setting(f"theme.{slot}")
    if old:
        (config.THEME_DIR / old).unlink(missing_ok=True)
    await ctx.broadcast_theme()
    return web.json_response({"ok": True, "theme": await ctx.theme_payload()})


async def media_file(request: web.Request) -> web.StreamResponse:
    """Signed, cookie-less image URL for AstrBot's downloader."""
    name = request.match_info.get("name", "")
    if not is_safe_image_name(name):
        return web.Response(status=404)
    token = request.query.get("token")
    if not _ctx(request).auth.verify_media_token(name, token):
        return web.Response(status=403)
    path = config.DATA_DIR / "uploads" / name
    if not path.is_file():
        return web.Response(status=404)
    return web.FileResponse(
        path, headers={"Cache-Control": "private, max-age=86400"}
    )


async def uploaded_image(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.Response(status=401)
    name = request.match_info.get("name", "")
    if not is_safe_image_name(name):
        return web.Response(status=404)
    path = config.DATA_DIR / "uploads" / name
    if not path.is_file():
        return web.Response(status=404)
    return web.FileResponse(
        path, headers={"Cache-Control": "private, max-age=86400"}
    )


async def astrbot_media(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.Response(status=401)
    relative = request.match_info.get("path", "")
    if not relative or ".." in Path(relative).parts:
        return web.Response(status=404)
    root = config.ASTRBOT_DATA_DIR.resolve()
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return web.Response(status=404)
    if candidate.suffix.lower() not in ALLOWED_IMAGE_SUFFIXES:
        return web.Response(status=404)
    if not candidate.is_file():
        return web.Response(status=404)
    return web.FileResponse(
        candidate, headers={"Cache-Control": "private, max-age=3600"}
    )


async def websocket(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)

    ws = web.WebSocketResponse(heartbeat=25, max_msg_size=4 * 1024 * 1024)
    await ws.prepare(request)
    await ctx.hub.add(ws)
    try:
        await ws.send_json(await ctx.init_payload())
        async for message in ws:
            if message.type == WSMsgType.TEXT:
                try:
                    data = json.loads(message.data)
                except json.JSONDecodeError:
                    continue
                if not isinstance(data, dict):
                    continue
                kind = data.get("type")
                if kind == "send":
                    await ctx.handle_web_send(data, ws)
                elif kind == "retry":
                    await ctx.handle_web_retry(data, ws)
                elif kind == "ping":
                    await ws.send_json({"type": "pong"})
            elif message.type == WSMsgType.ERROR:
                break
    finally:
        await ctx.hub.remove(ws)
    return ws


async def _start(app: web.Application) -> None:
    ctx: AppContext = app["ctx"]
    await ctx.onebot.start()


async def _cleanup(app: web.Application) -> None:
    ctx: AppContext = app["ctx"]
    await ctx.onebot.stop()
    ctx.store.close()


def create_app() -> web.Application:
    ctx = AppContext()
    app = web.Application(
        client_max_size=config.MAX_UPLOAD_MB * 1024 * 1024 + 2 * 1024 * 1024,
        middlewares=[security_headers],
    )
    app["ctx"] = ctx
    app.router.add_get("/", index)
    app.router.add_get("/healthz", health)
    app.router.add_post("/api/login", login)
    app.router.add_post("/api/logout", logout)
    app.router.add_get("/api/me", me)
    app.router.add_post("/api/upload", upload)
    app.router.add_get("/api/theme", get_theme)
    app.router.add_post("/api/theme/upload", upload_theme)
    app.router.add_post("/api/theme/reset", reset_theme)
    app.router.add_post("/api/theme/bot_name", set_bot_name)
    app.router.add_get("/theme/{name}", theme_file)
    app.router.add_get("/astrbot-media/{path:.*}", astrbot_media)
    app.router.add_get("/uploads/{name}", uploaded_image)
    app.router.add_get("/media/{name}", media_file)
    app.router.add_get("/ws", websocket)
    app.router.add_static("/static/", STATIC_DIR, show_index=False)
    app.on_startup.append(_start)
    app.on_cleanup.append(_cleanup)
    return app


def main() -> None:
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    app = create_app()
    web.run_app(app, host="0.0.0.0", port=config.PORT, access_log=None)


if __name__ == "__main__":
    main()
