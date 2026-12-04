"""Minimal OneBot v11 reverse-WebSocket client.

AstrBot exposes an aiocqhttp reverse WebSocket endpoint.  We connect as the
"universal" OneBot client, push message events, and answer the API calls that
AstrBot makes (mainly send_private_msg / send_msg).
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any, Awaitable, Callable

import aiohttp

log = logging.getLogger("webchat.onebot")

ActionHandler = Callable[[str, dict[str, Any]], Awaitable[Any]]
StatusHandler = Callable[[bool], Awaitable[None]]
StateHandler = Callable[[str], Awaitable[None]]


class OneBotClient:
    def __init__(
        self,
        url: str,
        self_id: int,
        access_token: str,
        action_handler: ActionHandler,
        status_handler: StatusHandler,
        state_handler: StateHandler | None = None,
    ) -> None:
        self.url = url
        self.self_id = int(self_id)
        self.access_token = access_token
        self._action_handler = action_handler
        self._status_handler = status_handler
        self._state_handler = state_handler

        self._ws: aiohttp.ClientWebSocketResponse | None = None
        self._send_lock = asyncio.Lock()
        self._task: asyncio.Task[None] | None = None
        self._heartbeat_task: asyncio.Task[None] | None = None
        self._stopping = False
        self.connected = False

    async def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run(), name="onebot-client")

    async def stop(self) -> None:
        self._stopping = True
        if self._heartbeat_task:
            self._heartbeat_task.cancel()
            self._heartbeat_task = None
        if self._ws is not None:
            await self._ws.close()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def send_event(self, event: dict[str, Any]) -> None:
        await self._send(event)

    async def _run(self) -> None:
        backoff = 1.0
        headers = {
            "X-Self-ID": str(self.self_id),
            "X-Client-Role": "universal",
            "User-Agent": "webchat-onebot/1.0",
        }
        if self.access_token:
            headers["Authorization"] = f"Token {self.access_token}"

        while not self._stopping:
            try:
                timeout = aiohttp.ClientTimeout(total=None, sock_connect=20, sock_read=None)
                async with aiohttp.ClientSession(timeout=timeout) as session:
                    async with session.ws_connect(
                        self.url,
                        headers=headers,
                        heartbeat=30,
                        autoping=True,
                        max_msg_size=32 * 1024 * 1024,
                    ) as ws:
                        self._ws = ws
                        await self._on_open()
                        backoff = 1.0
                        async for message in ws:
                            if message.type == aiohttp.WSMsgType.TEXT:
                                await self._on_text(message.data)
                            elif message.type == aiohttp.WSMsgType.BINARY:
                                try:
                                    await self._on_text(message.data.decode("utf-8"))
                                except UnicodeDecodeError:
                                    pass
                            elif message.type in (
                                aiohttp.WSMsgType.CLOSED,
                                aiohttp.WSMsgType.ERROR,
                            ):
                                break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.warning("OneBot connection failed: %s", exc)
                await self._notify_state("error")
            finally:
                await self._on_close()

            if self._stopping:
                break
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2.0, 30.0)

    async def _on_open(self) -> None:
        self.connected = True
        log.info("Connected to AstrBot OneBot endpoint %s as %s", self.url, self.self_id)
        await self._send(
            {
                "post_type": "meta_event",
                "meta_event_type": "lifecycle",
                "sub_type": "connect",
                "time": int(time.time()),
                "self_id": self.self_id,
            }
        )
        self._heartbeat_task = asyncio.create_task(
            self._heartbeat_loop(), name="onebot-heartbeat"
        )
        await self._notify_state("online")
        await self._notify_status(True)

    async def _on_close(self) -> None:
        was_connected = self.connected
        self.connected = False
        self._ws = None
        if self._heartbeat_task:
            self._heartbeat_task.cancel()
            self._heartbeat_task = None
        if was_connected:
            log.warning("AstrBot OneBot connection closed; reconnecting")
            await self._notify_state("connecting")
            await self._notify_status(False)

    async def _notify_state(self, state: str) -> None:
        if self._state_handler is None:
            return
        try:
            await self._state_handler(state)
        except Exception:
            log.exception("state handler failed")

    async def _heartbeat_loop(self) -> None:
        try:
            while True:
                await asyncio.sleep(30)
                await self._send(
                    {
                        "post_type": "meta_event",
                        "meta_event_type": "heartbeat",
                        "time": int(time.time()),
                        "self_id": self.self_id,
                        "interval": 30000,
                        "status": {"online": True, "good": True},
                    }
                )
        except asyncio.CancelledError:
            raise
        except Exception:
            return

    async def _notify_status(self, connected: bool) -> None:
        try:
            await self._status_handler(connected)
        except Exception:
            log.exception("status handler failed")

    async def _send(self, payload: dict[str, Any]) -> None:
        ws = self._ws
        if ws is None or ws.closed:
            raise ConnectionError("AstrBot WebSocket is not connected")
        async with self._send_lock:
            await ws.send_json(payload)

    async def _on_text(self, raw: str) -> None:
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            return
        if not isinstance(payload, dict):
            return
        if payload.get("post_type"):
            # AstrBot does not normally send events back, but ignore them if it does.
            return
        action = payload.get("action")
        if not isinstance(action, str) or not action:
            return
        asyncio.create_task(
            self._handle_action_call(payload), name=f"onebot-action-{action}"
        )

    async def _handle_action_call(self, payload: dict[str, Any]) -> None:
        action = str(payload.get("action") or "")
        params = payload.get("params")
        if not isinstance(params, dict):
            params = {}
        echo = payload.get("echo")
        try:
            data = await self._action_handler(action, params)
            response = {
                "status": "ok",
                "retcode": 0,
                "data": data,
                "echo": echo,
            }
        except Exception as exc:
            log.exception("OneBot action %s failed", action)
            response = {
                "status": "failed",
                "retcode": 1,
                "data": None,
                "echo": echo,
                "message": str(exc),
            }
        try:
            await self._send(response)
        except Exception:
            log.warning("Could not send OneBot action response for %s", action)
