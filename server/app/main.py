"""AstrBot web chat backend.

Runs an HTTP + WebSocket server for the browser and acts as one or more OneBot
v11 reverse-WebSocket clients for AstrBot's aiocqhttp adapter.  Every "session"
owns its own bot identity (self_id), endpoint and peer user, and its own history.
"""

from __future__ import annotations

import asyncio
import base64
import collections
import hashlib
import hmac
import itertools
import json
import logging
import mimetypes
import os
import secrets
import time
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse, urlunparse

from aiohttp import WSMsgType, web

from . import config
from .auth import Auth
from .onebot import OneBotClient
from .secure import SecureChannel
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


def _asset_version() -> str:
    """Short hash of the shipped index.html, used by the APK to detect drift."""
    try:
        return hashlib.sha256((STATIC_DIR / "index.html").read_bytes()).hexdigest()[:12]
    except Exception:
        return ""


ASSET_VERSION = _asset_version()

APP_VERSION = "1.3.0"
# AstrBot prefixes reasoning models' output with this marker (see
# core/pipeline/result_decorate/stage.py). Keep in sync with web/src/lib/reasoning.js.
REASONING_PREFIX = "🤔 思考:"
REASONING_SEPARATOR = "────"
DEFAULT_E2E = os.environ.get("WEBCHAT_E2E", "1") != "0"
LOG_BUFFER: collections.deque[dict[str, Any]] = collections.deque(maxlen=300)


class RingLogHandler(logging.Handler):
    """Keep the most recent log records for the /logs page."""

    def emit(self, record: logging.LogRecord) -> None:
        try:
            LOG_BUFFER.append(
                {
                    "time": record.created,
                    "level": record.levelname,
                    "name": record.name,
                    "message": record.getMessage(),
                }
            )
        except Exception:  # pragma: no cover - never break logging
            pass


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
    return "pbkdf2_sha256$200000${}${}".format(
        base64.b64encode(salt).decode("ascii"),
        base64.b64encode(digest).decode("ascii"),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iterations, salt_b64, digest_b64 = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt, int(iterations)
        )
        return hmac.compare_digest(digest, expected)
    except Exception:
        return False


def password_policy_error(password: str) -> str | None:
    """Same shape as AstrBot's WebUI: at least 8 chars, letters and digits."""
    if len(password) < 8:
        return "密码至少 8 位"
    if not any(ch.isalpha() for ch in password):
        return "密码需要包含字母"
    if not any(ch.isdigit() for ch in password):
        return "密码需要包含数字"
    return None

ALLOWED_IMAGE_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/bmp": ".bmp",
}
ALLOWED_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}
AVATAR_DIR = config.DATA_DIR / "avatars"
THEME_SLOTS = {"background", "bot_avatar", "user_avatar"}
SESSION_KEYS = (
    "name",
    "self_id",
    "ws_url",
    "access_token",
    "user_id",
    "user_name",
    "bot_name",
)
CONNECTION_KEYS = ("ws_url", "self_id", "access_token")


class Hub:
    """Connected browser WebSockets, each bound to its encryption channel."""

    def __init__(self, secure: SecureChannel) -> None:
        self.secure = secure
        self.clients: dict[web.WebSocketResponse, str] = {}

    async def add(self, ws: web.WebSocketResponse, sid: str) -> None:
        self.clients[ws] = sid

    async def remove(self, ws: web.WebSocketResponse) -> None:
        self.clients.pop(ws, None)

    async def send(self, ws: web.WebSocketResponse, payload: dict[str, Any]) -> None:
        sid = self.clients.get(ws)
        if sid is None:
            return
        if not self.secure.enabled or not sid:
            await ws.send_json(payload)
            return
        await ws.send_json(self.secure.seal_json(sid, payload))

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        dead: list[web.WebSocketResponse] = []
        for ws, sid in list(self.clients.items()):
            if ws.closed:
                dead.append(ws)
                continue
            try:
                if not self.secure.enabled or not sid:
                    await ws.send_json(payload)
                else:
                    await ws.send_json(self.secure.seal_json(sid, payload))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.pop(ws, None)


class AppContext:
    def __init__(self) -> None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        (config.DATA_DIR / "uploads").mkdir(parents=True, exist_ok=True)
        config.THEME_DIR.mkdir(parents=True, exist_ok=True)
        AVATAR_DIR.mkdir(parents=True, exist_ok=True)
        self.store = Store(config.DATA_DIR / "webchat.db")
        self.secure = SecureChannel()
        self.secure.enabled = DEFAULT_E2E
        self.hub = Hub(self.secure)
        self.auth = Auth(config.WEBCHAT_PASSWORD or "unused", config.DATA_DIR)
        self.password_hash = ""
        self.username = "webchat"
        self.must_change = False
        # session id -> OneBot client / live status
        self.conns: dict[int, OneBotClient] = {}
        self.status: dict[int, bool] = {}
        self.states: dict[int, str] = {}
        self.typing_tasks: dict[int, asyncio.Task[None]] = {}
        self.typing: set[int] = set()
        self._id_seq = itertools.count(int(time.time() * 1000) % 1_000_000_000)

    def next_message_id(self) -> int:
        value = next(self._id_seq)
        if value >= 2_000_000_000:
            self._id_seq = itertools.count(1_000_000_000)
            value = next(self._id_seq)
        return value

    # ------------------------------------------------------------- bootstrap

    async def bootstrap(self) -> None:
        """Create the first session from environment values on a fresh install."""
        values = await self.store.get_settings()
        self.password_hash = values.get("webchat.password_hash") or ""
        self.username = values.get("webchat.username") or "webchat"
        self.must_change = values.get("webchat.password_initial") == "1"

        stored_e2e = values.get("webchat.e2e")
        if stored_e2e is not None:
            self.secure.enabled = stored_e2e == "1"
        log.info("webchat: transport encryption %s", "on" if self.secure.enabled else "off")

        if not self.password_hash:
            if config.WEBCHAT_PASSWORD:
                # Existing deployment: keep the password the operator already knows.
                self.password_hash = hash_password(config.WEBCHAT_PASSWORD)
                self.must_change = False
                log.info("webchat: adopted WEBCHAT_PASSWORD as the login password")
            else:
                initial = secrets.token_urlsafe(9)
                self.password_hash = hash_password(initial)
                self.must_change = True
                log.warning("=" * 60)
                log.warning("WebChat 首次启动，已生成初始账号：")
                log.warning("  用户名: %s", self.username)
                log.warning("  初始密码: %s", initial)
                log.warning("登录后必须立即设置新密码，此密码只显示这一次。")
                log.warning("=" * 60)
            await self.store.set_setting("webchat.password_hash", self.password_hash)
        await self.store.set_setting(
            "webchat.password_initial", "1" if self.must_change else "0"
        )
        await self.store.set_setting("webchat.username", self.username)

        sessions = await self.store.sessions()
        if not sessions:
            values = await self.store.get_settings()
            bot_name = (values.get("bot.name") or "").strip() or config.BOT_NAME
            session_id = await self.store.create_session(
                name=(config.USER_NAME or "").strip() or "默认会话",
                self_id=config.SELF_ID,
                ws_url=config.ONEBOT_WS_URL,
                access_token=config.ONEBOT_ACCESS_TOKEN,
                user_id=config.USER_ID,
                user_name=config.USER_NAME,
                bot_name=bot_name,
            )
            adopted = await self.store.adopt_messages(session_id)
            log.info(
                "created bootstrap session %s from environment (%s old messages adopted)",
                session_id,
                adopted,
            )
            sessions = await self.store.sessions()
        for session in sessions:
            await self.start_conn(session)

    async def active_id(self) -> int:
        sessions = await self.store.sessions()
        ids = [session["id"] for session in sessions]
        if not ids:
            return 0
        values = await self.store.get_settings()
        try:
            session_id = int(values.get("active_session") or 0)
        except (TypeError, ValueError):
            session_id = 0
        return session_id if session_id in ids else ids[0]

    async def set_active(self, session_id: int) -> None:
        await self.store.set_setting("active_session", str(int(session_id)))

    async def check_password(self, username: str, password: str) -> bool:
        """A password changed in the UI wins over the WEBCHAT_PASSWORD default."""
        if not hmac.compare_digest(username.strip(), self.username):
            return False
        if self.password_hash:
            return verify_password(password, self.password_hash)
        return hmac.compare_digest(
            password.encode("utf-8"), config.WEBCHAT_PASSWORD.encode("utf-8")
        )

    # ------------------------------------------------------------ connection

    async def start_conn(self, session: dict[str, Any]) -> None:
        session_id = int(session["id"])
        if session_id in self.conns:
            return
        client = OneBotClient(
            session["ws_url"],
            int(session["self_id"]),
            session["access_token"],
            lambda action, params, sid=session_id: self.handle_action(sid, action, params),
            lambda connected, sid=session_id: self.on_status(sid, connected),
            lambda state, sid=session_id: self.on_state(sid, state),
        )
        self.conns[session_id] = client
        self.status.setdefault(session_id, False)
        self.states.setdefault(session_id, "connecting")
        await client.start()

    async def stop_conn(self, session_id: int) -> None:
        session_id = int(session_id)
        client = self.conns.pop(session_id, None)
        self.status[session_id] = False
        self.states[session_id] = "connecting"
        if client is not None:
            await client.stop()

    async def restart_conn(self, session: dict[str, Any]) -> None:
        await self.stop_conn(int(session["id"]))
        await self.start_conn(session)

    async def on_status(self, session_id: int, connected: bool) -> None:
        session_id = int(session_id)
        self.status[session_id] = connected
        log.info(
            "session %s upstream %s",
            session_id,
            "connected" if connected else "disconnected",
        )
        await self.hub.broadcast(
            {
                "type": "status",
                "session_id": session_id,
                "upstream": connected,
                "state": self.states.get(session_id, "connecting"),
            }
        )

    async def on_state(self, session_id: int, state: str) -> None:
        """state: connecting | online | error (drives the coloured dot in the UI)."""
        session_id = int(session_id)
        if state not in ("connecting", "online", "error"):
            state = "connecting"
        self.states[session_id] = state
        self.status[session_id] = state == "online"
        log.info("session %s state %s", session_id, state)
        await self.hub.broadcast(
            {
                "type": "status",
                "session_id": session_id,
                "upstream": state == "online",
                "state": state,
            }
        )

    # -------------------------------------------------------------- payload

    def session_public(
        self, session: dict[str, Any], summary: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        summary = summary or {}
        last = summary.get("last")
        preview = ""
        if last:
            preview = _preview_text(last["segments"]) or "[消息]"
        return {
            "id": session["id"],
            "name": session["name"],
            "self_id": session["self_id"],
            "ws_url": session["ws_url"],
            "user_id": session["user_id"],
            "user_name": session["user_name"],
            "bot_name": session["bot_name"] or config.BOT_NAME,
            "avatar": (
                f"/session-avatar/{session['avatar']}" if session["avatar"] else None
            ),
            "user_avatar": (
                f"/session-avatar/{session['user_avatar']}"
                if session.get("user_avatar")
                else None
            ),
            "has_token": bool(session["access_token"]),
            "upstream": self.status.get(int(session["id"]), False),
            "state": self.states.get(int(session["id"]), "connecting"),
            "unread": int(summary.get("unread") or 0),
            "last": (
                {
                    "text": preview,
                    "time": last["time"],
                    "direction": last["direction"],
                }
                if last
                else None
            ),
        }

    async def sessions_state(self) -> dict[str, Any]:
        sessions = await self.store.sessions()
        summaries = await self.store.summaries()
        return {
            "type": "sessions",
            "active": await self.active_id(),
            "sessions": [
                self.session_public(session, summaries.get(int(session["id"])))
                for session in sessions
            ],
        }

    async def broadcast_sessions(self) -> None:
        await self.hub.broadcast(await self.sessions_state())

    async def init_payload(self) -> dict[str, Any]:
        active = await self.active_id()
        session = await self.store.session(active) if active else None
        messages = await self.store.recent(active, 200) if active else []
        state = await self.sessions_state()
        return {
            "type": "init",
            "active": active,
            "sessions": state["sessions"],
            "messages": messages,
            "me": (
                {"id": str(session["user_id"]), "name": session["user_name"]}
                if session
                else {"id": "", "name": ""}
            ),
            "bot": (
                {
                    "id": str(session["self_id"]),
                    "name": session["bot_name"] or config.BOT_NAME,
                }
                if session
                else {"id": "", "name": ""}
            ),
            "upstream": self.status.get(active, False),
            "typing": False,
            "theme": await self.theme_payload(),
        }

    async def theme_payload(self) -> dict[str, str | None]:
        values = await self.store.get_settings()
        theme: dict[str, str | None] = {}
        for slot in ("background", "bot_avatar", "user_avatar"):
            name = values.get(f"theme.{slot}")
            theme[slot] = f"/theme/{name}" if name else None
        session = await self.store.session(await self.active_id())
        theme["bot_name"] = (session or {}).get("bot_name") or config.BOT_NAME
        return theme

    async def broadcast_theme(self) -> None:
        await self.hub.broadcast(
            {"type": "theme", "theme": await self.theme_payload()}
        )

    # ---------------------------------------------------------------- typing

    async def set_typing(
        self, session_id: int, value: bool, timeout: float | None = None
    ) -> None:
        session_id = int(session_id)
        task = self.typing_tasks.pop(session_id, None)
        if task is not None:
            task.cancel()
        if value:
            self.typing.add(session_id)
        else:
            self.typing.discard(session_id)
        await self.hub.broadcast(
            {"type": "typing", "session_id": session_id, "value": value}
        )
        if value and timeout:
            self.typing_tasks[session_id] = asyncio.create_task(
                self._typing_off_after(session_id, timeout),
                name=f"typing-off-{session_id}",
            )

    async def _typing_off_after(self, session_id: int, timeout: float) -> None:
        try:
            await asyncio.sleep(timeout)
            await self.hub.broadcast(
                {"type": "typing", "session_id": int(session_id), "value": False}
            )
        except asyncio.CancelledError:
            raise

    # ------------------------------------------------------------ web -> bot

    async def send_stop(self, session_id: int) -> bool:
        """Ask AstrBot to stop the agent run for this session (`/stop`)."""
        session_id = int(session_id)
        session = await self.store.session(session_id)
        client = self.conns.get(session_id)
        if session is None or client is None or not client.connected:
            return False
        event = {
            "post_type": "message",
            "message_type": "private",
            "sub_type": "friend",
            "time": int(time.time()),
            "self_id": int(session["self_id"]),
            "user_id": int(session["user_id"]),
            "message_id": self.next_message_id(),
            "message": [{"type": "text", "data": {"text": "/stop"}}],
            "raw_message": "/stop",
            "font": 0,
            "sender": {
                "user_id": int(session["user_id"]),
                "nickname": session["user_name"],
                "card": "",
                "role": "member",
            },
            "to_me": True,
        }
        try:
            await client.send_event(event)
            log.info("session %s: sent /stop to AstrBot", session_id)
            return True
        except Exception:
            log.warning("session %s: failed to send /stop", session_id, exc_info=True)
            return False

    async def resolve_session(self, raw: Any) -> dict[str, Any] | None:
        try:
            session_id = int(raw)
        except (TypeError, ValueError):
            session_id = 0
        if session_id <= 0:
            session_id = await self.active_id()
        return await self.store.session(session_id) if session_id else None

    async def handle_web_send(
        self, data: dict[str, Any], ws: web.WebSocketResponse
    ) -> None:
        session = await self.resolve_session(data.get("session_id"))
        if session is None:
            await self.hub.send(
                ws, {"type": "error", "message": "会话不存在，请先新建会话"}
            )
            return
        session_id = int(session["id"])

        raw_text = data.get("text")
        text = str(raw_text) if isinstance(raw_text, str) else ""
        text = text.strip()
        if len(text) > config.MAX_TEXT_LENGTH:
            await self.hub.send(
                ws,
                {
                    "type": "error",
                    "message": f"消息太长，最多 {config.MAX_TEXT_LENGTH} 个字符",
                },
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
            quote_message = await self.store.get_by_onebot_id(session_id, quote_id)
            if quote_message is None:
                quote_id = ""

        if not text and not image_names:
            await self.hub.send(ws, {"type": "error", "message": "不能发送空消息"})
            return

        ui_segments: list[dict[str, Any]] = []
        if quote_id:
            ui_segments.append(
                {
                    "type": "reply",
                    "id": quote_id,
                    "text": _strip_reasoning(flatten_text(quote_message["segments"]))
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
            "self_id": int(session["self_id"]),
            "user_id": int(session["user_id"]),
            "message_id": message_id,
            "message": onebot_segments,
            "raw_message": flatten_text(ui_segments),
            "font": 0,
            "sender": {
                "user_id": int(session["user_id"]),
                "nickname": session["user_name"],
                "card": "",
                "role": "member",
            },
            "to_me": True,
        }

        message = await self.store.add(
            session_id=session_id,
            direction="user",
            sender_id=str(session["user_id"]),
            sender_name=session["user_name"],
            segments=ui_segments,
            onebot_message_id=str(message_id),
            onebot_event=json.dumps(event, ensure_ascii=False),
            status="sending",
        )
        await self.hub.broadcast(
            {"type": "message", "session_id": session_id, "message": message}
        )
        await self.set_typing(session_id, True, timeout=90)

        client = self.conns.get(session_id)
        if client is None:
            await self.store.update_status(message["id"], "failed")
            await self.hub.broadcast(
                {
                    "type": "message_status",
                    "session_id": session_id,
                    "id": message["id"],
                    "status": "failed",
                }
            )
            await self.set_typing(session_id, False)
            await self.hub.send(
                ws, {"type": "error", "message": "该会话未连接 AstrBot，消息发送失败"}
            )
            return

        try:
            await client.send_event(event)
        except Exception:
            await self.store.update_status(message["id"], "failed")
            await self.hub.broadcast(
                {
                    "type": "message_status",
                    "session_id": session_id,
                    "id": message["id"],
                    "status": "failed",
                }
            )
            await self.set_typing(session_id, False)
            await self.hub.send(
                ws,
                {
                    "type": "error",
                    "message": "AstrBot 未连接，消息发送失败；恢复后可点击红色感叹号重发",
                },
            )
            return

        await self.store.update_status(message["id"], "sent")
        await self.hub.broadcast(
            {
                "type": "message_status",
                "session_id": session_id,
                "id": message["id"],
                "status": "sent",
            }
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
        session_id = int(message["session_id"])
        event = message.get("onebot_event")
        if not isinstance(event, dict):
            return
        client = self.conns.get(session_id)
        if client is None:
            await self.hub.send(
                ws, {"type": "error", "message": "该会话未连接 AstrBot，重发失败"}
            )
            return

        await self.store.update_status(local_id, "sending")
        await self.hub.broadcast(
            {
                "type": "message_status",
                "session_id": session_id,
                "id": local_id,
                "status": "sending",
            }
        )
        try:
            await client.send_event(event)
        except Exception:
            await self.store.update_status(local_id, "failed")
            await self.hub.broadcast(
                {
                    "type": "message_status",
                    "session_id": session_id,
                    "id": local_id,
                    "status": "failed",
                }
            )
            await self.hub.send(
                ws, {"type": "error", "message": "AstrBot 仍未连接，重发失败"}
            )
            return
        await self.store.update_status(local_id, "sent")
        await self.hub.broadcast(
            {
                "type": "message_status",
                "session_id": session_id,
                "id": local_id,
                "status": "sent",
            }
        )

    # ------------------------------------------------------------ bot -> web

    async def handle_action(
        self, session_id: int, action: str, params: dict[str, Any]
    ) -> Any:
        session = await self.store.session(int(session_id))
        if session is None:
            raise ValueError(f"session {session_id} no longer exists")
        bot_name = session["bot_name"] or config.BOT_NAME

        if action in ("send_private_msg", "send_msg"):
            if action == "send_msg" and params.get("message_type") == "group":
                log.info("Ignoring group send_msg from AstrBot")
                return {"message_id": self.next_message_id()}

            segments = normalize_message(params.get("message"))
            if not segments:
                await self.set_typing(session_id, False)
                return {"message_id": self.next_message_id()}
            self.localize_images(segments)

            ack = "".join(
                str(segment.get("text") or "")
                for segment in segments
                if segment.get("type") == "text"
            ).strip()
            if ack.startswith("✅ Requested to stop") or ack.startswith(
                "✅ No running tasks"
            ):
                log.info("session %s: suppressed /stop acknowledgement", session_id)
                await self.set_typing(session_id, False)
                return {"message_id": self.next_message_id()}

            for segment in segments:
                if segment.get("type") == "reply" and segment.get("id"):
                    quoted = await self.store.get_by_onebot_id(
                        session_id, str(segment["id"])
                    )
                    if quoted is not None:
                        segment["text"] = _strip_reasoning(
                            flatten_text(quoted["segments"])
                        )
                        segment["sender"] = quoted["sender"]["name"]

            message_id = self.next_message_id()
            message = await self.store.add(
                session_id=session_id,
                direction="bot",
                sender_id=str(session["self_id"]),
                sender_name=bot_name,
                segments=segments,
                onebot_message_id=str(message_id),
                onebot_event=None,
                status="sent",
            )
            await self.hub.broadcast(
                {"type": "message", "session_id": session_id, "message": message}
            )
            await self.set_typing(session_id, False)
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
                session_id=session_id,
                direction="bot",
                sender_id=str(session["self_id"]),
                sender_name=bot_name,
                segments=segments,
                onebot_message_id=str(message_id),
                onebot_event=None,
                status="sent",
            )
            await self.hub.broadcast(
                {"type": "message", "session_id": session_id, "message": message}
            )
            await self.set_typing(session_id, False)
            return {"message_id": message_id}

        if action == "get_msg":
            message_id = str(params.get("message_id") or "")
            quoted = await self.store.get_by_onebot_id(session_id, message_id)
            if quoted is None:
                raise ValueError(f"message {message_id} not found")
            return self._build_event(quoted, session)

        if action == "get_login_info":
            return {
                "user_id": int(session["self_id"]),
                "nickname": bot_name,
            }

        if action == "get_status":
            client = self.conns.get(int(session_id))
            online = bool(client and client.connected)
            return {"online": online, "good": online}

        if action == "get_version_info":
            return {
                "app_name": "webchat-onebot",
                "app_version": "1.1.0",
                "protocol_version": "v11",
            }

        if action == "get_friend_list":
            return [
                {
                    "user_id": int(session["user_id"]),
                    "nickname": session["user_name"],
                    "remark": session["user_name"],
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
                "user_id": int(params.get("user_id") or session["user_id"]),
                "nickname": session["user_name"],
                "nick": session["user_name"],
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

        log.info(
            "Unhandled OneBot action: %s session=%s params=%s", action, session_id, params
        )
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
    def _build_event(
        message: dict[str, Any], session: dict[str, Any]
    ) -> dict[str, Any]:
        stored = message.get("onebot_event")
        if isinstance(stored, dict):
            return stored
        is_bot = message["direction"] == "bot"
        try:
            message_id = int(message.get("onebot_message_id") or message["id"])
        except (TypeError, ValueError):
            message_id = int(message["id"])
        self_id = int(session["self_id"])
        peer_id = int(session["user_id"])
        user_id = self_id if is_bot else peer_id
        return {
            "post_type": "message",
            "message_type": "private",
            "sub_type": "friend",
            "time": int(message["time"]),
            "self_id": self_id,
            "user_id": user_id,
            "message_id": message_id,
            "message": to_onebot_segments(message["segments"]),
            "raw_message": flatten_text(message["segments"]),
            "font": 0,
            "sender": {
                "user_id": user_id,
                "nickname": (session["bot_name"] or config.BOT_NAME)
                if is_bot
                else session["user_name"],
                "card": "",
                "role": "member",
            },
            "to_me": not is_bot,
        }


def _strip_reasoning(text: str) -> str:
    """Drop AstrBot's ``🤔 思考: … ────`` prefix when building a preview."""
    stripped = text.lstrip()
    if not stripped.startswith(REASONING_PREFIX):
        return text
    index = stripped.find(REASONING_SEPARATOR)
    if index == -1:
        return ""
    return stripped[index + len(REASONING_SEPARATOR) :].lstrip("\n").strip()


def _preview_text(segments: list[dict[str, Any]]) -> str:
    """Short one-line preview for the session list."""
    parts: list[str] = []
    for segment in segments or []:
        if not isinstance(segment, dict):
            continue
        kind = segment.get("type")
        if kind == "text":
            parts.append(_strip_reasoning(str(segment.get("text") or "")))
        elif kind == "image":
            parts.append("[图片]")
        elif kind == "face":
            parts.append(str(segment.get("emoji") or "[表情]"))
        elif kind == "forward":
            parts.append("[聊天记录]")
        elif kind == "recall":
            parts.append(str(segment.get("text") or "撤回了一条消息"))
        elif kind == "reply":
            continue
        else:
            parts.append(str(segment.get("label") or "[消息]"))
    return " ".join("".join(parts).split())[:40]


def normalize_ws_url(raw: str) -> str | None:
    """Accept ``host:port``, ``ws://host:port`` or a full URL and return a ws URL."""
    value = (raw or "").strip()
    if not value:
        return None
    if "://" not in value:
        value = "ws://" + value
    parsed = urlparse(value)
    if parsed.scheme not in ("ws", "wss") or not parsed.netloc:
        return None
    path = parsed.path or "/ws"
    if path == "/":
        path = "/ws"
    return urlunparse((parsed.scheme, parsed.netloc, path, "", parsed.query, ""))


def parse_session_payload(
    data: dict[str, Any], existing: dict[str, Any] | None = None
) -> tuple[dict[str, Any], str | None]:
    merged: dict[str, Any] = dict(existing or {})
    for key in SESSION_KEYS:
        if key in data:
            merged[key] = data[key]

    name = " ".join(str(merged.get("name") or "").split())[:40]
    if not name:
        return {}, "会话名称不能为空"

    try:
        self_id = int(str(merged.get("self_id") or "").strip())
    except (TypeError, ValueError):
        return {}, "self_id 必须是数字"
    if self_id <= 0:
        return {}, "self_id 必须是正整数"

    try:
        user_id = int(str(merged.get("user_id") or "").strip())
    except (TypeError, ValueError):
        return {}, "对端 user_id 必须是数字"
    if user_id <= 0:
        return {}, "对端 user_id 必须是正整数"

    ws_url = normalize_ws_url(str(merged.get("ws_url") or ""))
    if ws_url is None:
        return {}, "反向 WebSocket 地址无效，应形如 ws://host:6199/ws"

    user_name = " ".join(str(merged.get("user_name") or "").split())[:40] or "网页用户"
    bot_name = " ".join(str(merged.get("bot_name") or "").split())[:20]
    access_token = str(merged.get("access_token") or "").strip()

    return (
        {
            "name": name,
            "self_id": self_id,
            "ws_url": ws_url,
            "access_token": access_token,
            "user_id": user_id,
            "user_name": user_name,
            "bot_name": bot_name,
        },
        None,
    )


@web.middleware
async def encrypted_channel(
    request: web.Request, handler: Any
) -> web.StreamResponse:
    """Decrypt JSON request bodies and seal JSON responses (see secure.py)."""
    ctx = _ctx(request)
    if not ctx.secure.enabled:
        return await handler(request)
    path = request.path
    if not path.startswith("/api/") or path in ("/api/handshake", "/api/crypto"):
        return await handler(request)

    multipart = request.content_type.startswith("multipart/")
    if request.method == "GET" or multipart:
        sid = request.headers.get("X-SC-Sid", "")
        if ctx.secure.get(sid) is None:
            return web.json_response(
                {"ok": False, "error": "加密通道未建立", "code": "channel"},
                status=428,
            )
        response = await handler(request)
    else:
        raw = await request.read()
        try:
            envelope = json.loads(raw.decode("utf-8") or "{}")
            sid = str(envelope["sid"])
            counter = int(envelope["n"])
            blob = str(envelope["ct"])
            payload = ctx.secure.open_json(sid, counter, blob)
        except Exception:
            return web.json_response(
                {"ok": False, "error": "加密通道校验失败", "code": "channel"},
                status=428,
            )
        # Let handlers keep using request.json() on the decrypted body.
        request._read_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        try:
            response = await handler(request)
        finally:
            request._read_bytes = b""

    if not isinstance(response, web.Response) or response.content_type != "application/json":
        return response
    channel = ctx.secure.get(sid)
    body = response.body
    if channel is None or body is None:
        return response
    sealed = json.dumps(
        {"sid": sid, "ct": channel.seal(body)}, separators=(",", ":")
    ).encode("utf-8")
    response._body = sealed
    response._length_check = False
    response.headers["Content-Length"] = str(len(sealed))
    response.content_type = "application/json"
    return response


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


async def spa(request: web.Request) -> web.StreamResponse:
    """Serve the single-page app for every UI route."""
    return web.FileResponse(
        STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"}
    )


async def logs_api(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    level = (request.query.get("level") or "").upper()
    try:
        limit = max(1, min(int(request.query.get("limit") or 200), 300))
    except (TypeError, ValueError):
        limit = 200
    entries = list(LOG_BUFFER)
    if level in ("INFO", "WARNING", "ERROR"):
        entries = [entry for entry in entries if entry["level"] == level]
    return web.json_response({"ok": True, "logs": entries[-limit:]})


async def change_password(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    if not isinstance(data, dict):
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    current = str(data.get("current") or "")
    new_password = str(data.get("next") or "")
    policy = password_policy_error(new_password)
    if policy:
        return web.json_response({"ok": False, "error": policy}, status=400)
    if await ctx.check_password(ctx.username, current) is False:
        return web.json_response({"ok": False, "error": "当前密码错误"}, status=403)
    ctx.password_hash = hash_password(new_password)
    ctx.must_change = False
    await ctx.store.set_setting("webchat.password_hash", ctx.password_hash)
    await ctx.store.set_setting("webchat.password_initial", "0")
    log.info("webchat password updated")
    return web.json_response({"ok": True})


async def health(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    active = await ctx.active_id()
    return web.json_response(
        {
            "ok": True,
            "upstream": ctx.status.get(active, False),
            "sessions": len(ctx.conns),
        }
    )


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
    username = (
        str(data.get("username") or "webchat").strip()
        if isinstance(data, dict)
        else "webchat"
    )
    password = str(data.get("password") or "") if isinstance(data, dict) else ""
    if not await ctx.check_password(username, password):
        log.warning("login failed from %s (user=%s)", ip, username)
        return web.json_response(
            {"ok": False, "error": "用户名或密码错误"}, status=403
        )
    ctx.auth.reset_attempts(ip)
    log.info("login ok from %s (user=%s)", ip, username)
    response = web.json_response({"ok": True, "must_change": ctx.must_change})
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
    active = await ctx.active_id()
    session = await ctx.store.session(active) if active else None
    state = await ctx.sessions_state()
    return web.json_response(
        {
            "authenticated": True,
            "active": active,
            "version": APP_VERSION,
            "username": ctx.username,
            "must_change": ctx.must_change,
            "sessions": state["sessions"],
            "me": (
                {"id": str(session["user_id"]), "name": session["user_name"]}
                if session
                else {"id": "", "name": ""}
            ),
            "bot": (
                {
                    "id": str(session["self_id"]),
                    "name": session["bot_name"] or config.BOT_NAME,
                }
                if session
                else {"id": "", "name": ""}
            ),
            "upstream": ctx.status.get(active, False),
            "theme": await ctx.theme_payload(),
        }
    )


async def sessions_list(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    state = await ctx.sessions_state()
    return web.json_response({"ok": True, **state})


async def session_create(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    if not isinstance(data, dict):
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)

    fields, error = parse_session_payload(data)
    if error:
        return web.json_response({"ok": False, "error": error}, status=400)

    session_id = await ctx.store.create_session(
        name=fields["name"],
        self_id=fields["self_id"],
        ws_url=fields["ws_url"],
        access_token=fields["access_token"],
        user_id=fields["user_id"],
        user_name=fields["user_name"],
        bot_name=fields["bot_name"],
    )
    session = await ctx.store.session(session_id)
    if session is not None:
        await ctx.start_conn(session)
    if len(await ctx.store.sessions()) == 1:
        await ctx.set_active(session_id)
    log.info("session created: %s (%s)", fields["name"], session_id)
    await ctx.broadcast_sessions()
    state = await ctx.sessions_state()
    return web.json_response(
        {"ok": True, "id": session_id, **state}, status=201
    )


async def session_update(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的会话"}, status=400)
    existing = await ctx.store.session(session_id)
    if existing is None:
        return web.json_response({"ok": False, "error": "会话不存在"}, status=404)

    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    if not isinstance(data, dict):
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)

    fields, error = parse_session_payload(data, existing)
    if error:
        return web.json_response({"ok": False, "error": error}, status=400)

    await ctx.store.update_session(session_id, fields)
    updated = await ctx.store.session(session_id)
    if updated is not None and any(
        str(fields[key]) != str(existing.get(key) or "") for key in CONNECTION_KEYS
    ):
        await ctx.restart_conn(updated)
    log.info("session updated: %s", session_id)
    await ctx.broadcast_sessions()
    state = await ctx.sessions_state()
    return web.json_response({"ok": True, **state})


async def session_delete(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的会话"}, status=400)
    session = await ctx.store.session(session_id)
    if session is None:
        return web.json_response({"ok": False, "error": "会话不存在"}, status=404)

    await ctx.stop_conn(session_id)
    await ctx.store.delete_session(session_id)
    if session.get("avatar"):
        (AVATAR_DIR / session["avatar"]).unlink(missing_ok=True)
    if session.get("user_avatar"):
        (AVATAR_DIR / session["user_avatar"]).unlink(missing_ok=True)
    log.info("session deleted: %s (%s)", session.get("name"), session_id)
    remaining = await ctx.store.sessions()
    active = await ctx.active_id()
    if active == session_id or not remaining:
        await ctx.set_active(remaining[0]["id"] if remaining else 0)
    await ctx.broadcast_sessions()
    state = await ctx.sessions_state()
    return web.json_response({"ok": True, **state})


async def session_activate(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的会话"}, status=400)
    session = await ctx.store.session(session_id)
    if session is None:
        return web.json_response({"ok": False, "error": "会话不存在"}, status=404)
    await ctx.set_active(session_id)
    await ctx.broadcast_sessions()
    return web.json_response(
        {
            "ok": True,
            "active": session_id,
            "me": {"id": str(session["user_id"]), "name": session["user_name"]},
            "bot": {
                "id": str(session["self_id"]),
                "name": session["bot_name"] or config.BOT_NAME,
            },
            "upstream": ctx.status.get(session_id, False),
            "state": ctx.states.get(session_id, "connecting"),
            "messages": await ctx.store.recent(session_id, 200),
        }
    )


async def session_read(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的会话"}, status=400)
    if await ctx.store.session(session_id) is None:
        return web.json_response({"ok": False, "error": "会话不存在"}, status=404)
    await ctx.store.set_last_read(session_id)
    await ctx.broadcast_sessions()
    state = await ctx.sessions_state()
    return web.json_response({"ok": True, **state})


async def session_avatar(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的会话"}, status=400)
    session = await ctx.store.session(session_id)
    if session is None:
        return web.json_response({"ok": False, "error": "会话不存在"}, status=404)
    slot = request.query.get("slot", "bot")
    if slot not in ("bot", "user"):
        return web.json_response({"ok": False, "error": "未知的头像类型"}, status=400)
    field = "user_avatar" if slot == "user" else "avatar"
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
        target = AVATAR_DIR / name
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
            return web.json_response({"ok": False, "error": "图片太大"}, status=413)
        if size == 0:
            target.unlink(missing_ok=True)
            return web.json_response({"ok": False, "error": "空文件"}, status=400)

        old = session.get(field) or ""
        await ctx.store.set_avatar(session_id, name, slot)
        if old:
            (AVATAR_DIR / old).unlink(missing_ok=True)
        await ctx.broadcast_sessions()
        state = await ctx.sessions_state()
        return web.json_response({"ok": True, **state})

    return web.json_response({"ok": False, "error": "没有找到文件"}, status=400)


async def session_avatar_reset(request: web.Request) -> web.StreamResponse:
    """Drop the per-session avatar so it falls back to the global one."""
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的会话"}, status=400)
    session = await ctx.store.session(session_id)
    if session is None:
        return web.json_response({"ok": False, "error": "会话不存在"}, status=404)
    slot = request.query.get("slot", "bot")
    if slot not in ("bot", "user"):
        return web.json_response({"ok": False, "error": "未知的头像类型"}, status=400)
    field = "user_avatar" if slot == "user" else "avatar"
    old = session.get(field) or ""
    await ctx.store.set_avatar(session_id, "", slot)
    if old:
        (AVATAR_DIR / old).unlink(missing_ok=True)
    log.info("session avatar reset: %s", session_id)
    await ctx.broadcast_sessions()
    state = await ctx.sessions_state()
    return web.json_response({"ok": True, **state})


async def session_avatar_file(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.Response(status=401)
    name = request.match_info.get("name", "")
    if not is_safe_image_name(name):
        return web.Response(status=404)
    path = AVATAR_DIR / name
    if not path.is_file():
        return web.Response(status=404)
    return web.FileResponse(
        path, headers={"Cache-Control": "private, max-age=86400"}
    )


RECALL_WINDOW = 60.0


async def security_settings(request: web.Request) -> web.StreamResponse:
    """Toggle application-layer transport encryption at runtime."""
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    enabled = bool(data.get("e2e"))
    ctx.secure.enabled = enabled
    await ctx.store.set_setting("webchat.e2e", "1" if enabled else "0")
    log.warning(
        "transport encryption %s via settings", "enabled" if enabled else "disabled"
    )
    return web.json_response({"ok": True, "e2e": enabled})


async def assets_info(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    return web.json_response({"ok": True, "version": ASSET_VERSION})


async def message_recall(request: web.Request) -> web.StreamResponse:
    """Local recall: hide the content and leave a tombstone (AstrBot keeps its copy)."""
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        local_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的消息"}, status=400)

    message = await ctx.store.get_by_id(local_id)
    if message is None:
        return web.json_response({"ok": False, "error": "消息不存在"}, status=404)
    if message["direction"] != "user":
        return web.json_response(
            {"ok": False, "error": "只能撤回自己发送的消息"}, status=403
        )
    age = time.time() - float(message["time"])
    if age > RECALL_WINDOW:
        return web.json_response(
            {"ok": False, "error": "超过 1 分钟，无法撤回"}, status=400
        )

    segments = [{"type": "recall", "direction": "user", "text": "你撤回了一条消息"}]
    await ctx.store.recall_message(local_id, segments)
    updated = await ctx.store.get_by_id(local_id)
    log.info("message recalled: %s (age %.1fs)", local_id, age)
    await ctx.hub.broadcast(
        {
            "type": "message_updated",
            "session_id": message["session_id"],
            "message": updated,
        }
    )
    # Recalling a message is also the signal to abort a reply that is still
    # being generated for this session.
    if int(message["session_id"]) in ctx.typing:
        await ctx.send_stop(message["session_id"])
        await ctx.set_typing(message["session_id"], False)
    return web.json_response({"ok": True, "message": updated})


async def message_delete(request: web.Request) -> web.StreamResponse:
    """Delete one message from the local history only."""
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        local_id = int(request.match_info.get("id", ""))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "无效的消息"}, status=400)
    message = await ctx.store.get_by_id(local_id)
    if message is None:
        return web.json_response({"ok": False, "error": "消息不存在"}, status=404)
    await ctx.store.delete_message(local_id)
    log.info("message deleted: %s", local_id)
    await ctx.hub.broadcast(
        {
            "type": "message_deleted",
            "session_id": message["session_id"],
            "ids": [local_id],
        }
    )
    return web.json_response({"ok": True})


async def messages_delete(request: web.Request) -> web.StreamResponse:
    """Batch delete messages from the local history only."""
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        data = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "请求格式错误"}, status=400)
    raw = data.get("ids") if isinstance(data, dict) else None
    if not isinstance(raw, list) or not raw:
        return web.json_response({"ok": False, "error": "没有选中消息"}, status=400)
    ids: list[int] = []
    for value in raw[:200]:
        try:
            ids.append(int(value))
        except (TypeError, ValueError):
            continue
    if not ids:
        return web.json_response({"ok": False, "error": "没有选中消息"}, status=400)

    by_session: dict[int, list[int]] = {}
    for local_id in ids:
        message = await ctx.store.get_by_id(local_id)
        if message is not None:
            by_session.setdefault(int(message["session_id"]), []).append(local_id)
    removed = await ctx.store.delete_messages(ids)
    log.info("messages deleted: %s", removed)
    for session_id, session_ids in by_session.items():
        await ctx.hub.broadcast(
            {
                "type": "message_deleted",
                "session_id": session_id,
                "ids": session_ids,
            }
        )
    return web.json_response({"ok": True, "deleted": removed})


async def messages_list(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    try:
        session_id = int(request.query.get("session") or 0)
    except (TypeError, ValueError):
        session_id = 0
    if session_id <= 0:
        session_id = await ctx.active_id()
    if not session_id:
        return web.json_response({"ok": True, "session": 0, "messages": []})
    return web.json_response(
        {
            "ok": True,
            "session": session_id,
            "messages": await ctx.store.recent(session_id, 200),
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
    """Deprecated: bot name now lives on the active session."""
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
    active = await ctx.active_id()
    if not active:
        return web.json_response({"ok": False, "error": "没有会话"}, status=400)
    await ctx.store.update_session(active, {"bot_name": name})
    await ctx.broadcast_sessions()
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


async def crypto_info(request: web.Request) -> web.StreamResponse:
    """Plaintext probe so the client knows whether it must encrypt."""
    ctx = _ctx(request)
    return web.json_response(
        {"ok": True, "required": ctx.secure.enabled, "version": APP_VERSION}
    )


async def handshake(request: web.Request) -> web.StreamResponse:
    """Ephemeral X25519 handshake; returns the channel id and server pubkey."""
    try:
        data = await request.json()
        client_pub = str(data.get("client_pub") or "")
        if not client_pub:
            raise ValueError("missing client key")
        result = _ctx(request).secure.handshake(client_pub)
    except Exception:
        return web.json_response({"ok": False, "error": "握手失败"}, status=400)
    return web.json_response(result)


async def websocket(request: web.Request) -> web.StreamResponse:
    ctx = _ctx(request)
    if not ctx.auth.is_authenticated(request):
        return web.json_response({"ok": False, "error": "未登录"}, status=401)
    sid = request.query.get("sid", "")
    if ctx.secure.enabled and ctx.secure.get(sid) is None:
        log.warning("websocket rejected: unknown channel sid=%r", sid[:8])
        return web.json_response(
            {"ok": False, "error": "加密通道未建立", "code": "channel"}, status=428
        )
    if not ctx.secure.enabled:
        sid = ""

    ws = web.WebSocketResponse(heartbeat=25, max_msg_size=4 * 1024 * 1024)
    await ws.prepare(request)
    await ctx.hub.add(ws, sid)
    log.info("websocket open sid=%s", sid[:8])
    try:
        await ctx.hub.send(ws, await ctx.init_payload())
        async for message in ws:
            if message.type == WSMsgType.TEXT:
                try:
                    envelope = json.loads(message.data)
                    if not isinstance(envelope, dict):
                        continue
                    if ctx.secure.enabled:
                        if envelope.get("sid") != sid:
                            continue
                        data = ctx.secure.open_json(
                            sid, int(envelope.get("n")), str(envelope.get("ct"))
                        )
                    else:
                        data = envelope
                except Exception:
                    continue
                kind = data.get("type")
                if kind == "send":
                    await ctx.handle_web_send(data, ws)
                elif kind == "retry":
                    await ctx.handle_web_retry(data, ws)
                elif kind == "switch_session":
                    session = await ctx.resolve_session(data.get("session_id"))
                    if session is not None:
                        await ctx.set_active(int(session["id"]))
                        await ctx.broadcast_sessions()
                        await ctx.hub.send(ws, await ctx.init_payload())
                elif kind == "ping":
                    await ctx.hub.send(ws, {"type": "pong"})
            elif message.type == WSMsgType.ERROR:
                break
    finally:
        await ctx.hub.remove(ws)
        log.info("websocket closed sid=%s", sid[:8])
    return ws


async def _start(app: web.Application) -> None:
    ctx: AppContext = app["ctx"]
    await ctx.bootstrap()


async def _cleanup(app: web.Application) -> None:
    ctx: AppContext = app["ctx"]
    for session_id in list(ctx.conns.keys()):
        await ctx.stop_conn(session_id)
    ctx.store.close()


def create_app() -> web.Application:
    ctx = AppContext()
    app = web.Application(
        client_max_size=config.MAX_UPLOAD_MB * 1024 * 1024 + 2 * 1024 * 1024,
        middlewares=[security_headers, encrypted_channel],
    )
    app["ctx"] = ctx
    app.router.add_get("/api/crypto", crypto_info)
    app.router.add_post("/api/handshake", handshake)
    app.router.add_get("/", spa)
    app.router.add_get("/chat", spa)
    app.router.add_get("/logs", spa)
    app.router.add_get("/settings", spa)
    app.router.add_get("/healthz", health)
    app.router.add_post("/api/login", login)
    app.router.add_post("/api/logout", logout)
    app.router.add_get("/api/me", me)
    app.router.add_get("/api/logs", logs_api)
    app.router.add_post("/api/password", change_password)
    app.router.add_get("/api/sessions", sessions_list)
    app.router.add_post("/api/sessions", session_create)
    app.router.add_put("/api/sessions/{id}", session_update)
    app.router.add_delete("/api/sessions/{id}", session_delete)
    app.router.add_post("/api/sessions/{id}/activate", session_activate)
    app.router.add_post("/api/sessions/{id}/read", session_read)
    app.router.add_post("/api/sessions/{id}/avatar", session_avatar)
    app.router.add_post("/api/sessions/{id}/avatar/reset", session_avatar_reset)
    app.router.add_get("/session-avatar/{name}", session_avatar_file)
    app.router.add_get("/api/messages", messages_list)
    app.router.add_get("/api/assets", assets_info)
    app.router.add_post("/api/security", security_settings)
    app.router.add_post("/api/messages/delete", messages_delete)
    app.router.add_post("/api/messages/{id}/recall", message_recall)
    app.router.add_delete("/api/messages/{id}", message_delete)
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
    logging.getLogger().addHandler(RingLogHandler())
    app = create_app()
    web.run_app(app, host="0.0.0.0", port=config.PORT, access_log=None)


if __name__ == "__main__":
    main()
