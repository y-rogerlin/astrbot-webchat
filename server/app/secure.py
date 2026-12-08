"""Application-layer encryption for the browser <-> server channel.

Threat model: a *passive* eavesdropper on plain HTTP (same Wi-Fi, ISP,
network tap). Each browser tab performs an ephemeral X25519 handshake and
then talks ChaCha20-Poly1305 envelopes; without either private key the
observer cannot recover the content.

An active man-in-the-middle is explicitly out of scope: the page itself is
served over HTTP, so anyone able to rewrite it can also strip the crypto.
Use HTTPS if that matters.
"""

from __future__ import annotations

import base64
import json
import os
import secrets
import time
from typing import Any

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import (
    X25519PrivateKey,
    X25519PublicKey,
)
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

SESSION_TTL = 6 * 3600
MAX_SESSIONS = 128
HKDF_INFO = b"webchat-e2e-v1"
NONCE_SIZE = 12


def _b64encode(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def _b64decode(value: str) -> bytes:
    return base64.b64decode(value.encode("ascii") if isinstance(value, str) else value)


class Channel:
    __slots__ = ("sid", "c2s", "s2c", "last_in", "created", "last_seen")

    def __init__(self, sid: str, c2s_key: bytes, s2c_key: bytes) -> None:
        self.sid = sid
        self.c2s = ChaCha20Poly1305(c2s_key)
        self.s2c = ChaCha20Poly1305(s2c_key)
        self.last_in = 0
        self.created = time.time()
        self.last_seen = self.created

    def open(self, counter: int, blob: str) -> bytes:
        """Decrypt one client frame; counter must strictly increase (replay guard)."""
        if counter <= self.last_in:
            raise ValueError("replayed frame")
        raw = _b64decode(blob)
        if len(raw) <= NONCE_SIZE:
            raise ValueError("short frame")
        nonce, payload = raw[:NONCE_SIZE], raw[NONCE_SIZE:]
        plain = self.c2s.decrypt(nonce, payload, None)
        self.last_in = counter
        self.last_seen = time.time()
        return plain

    def seal(self, plaintext: bytes) -> str:
        nonce = os.urandom(NONCE_SIZE)
        return _b64encode(nonce + self.s2c.encrypt(nonce, plaintext, None))


class SecureChannel:
    """In-memory registry of per-tab encryption channels."""

    def __init__(self) -> None:
        self.channels: dict[str, Channel] = {}
        # Runtime switch: the settings page can turn transport encryption off
        # without restarting the container (see /api/security in main.py).
        self.enabled = True

    # -- lifecycle ---------------------------------------------------------
    def handshake(self, client_pub_b64: str) -> dict[str, Any]:
        client_pub = X25519PublicKey.from_public_bytes(_b64decode(client_pub_b64))
        server_private = X25519PrivateKey.generate()
        shared = server_private.exchange(client_pub)
        sid = secrets.token_hex(16)
        okm = HKDF(
            algorithm=hashes.SHA256(),
            length=64,
            salt=sid.encode("ascii"),
            info=HKDF_INFO,
        ).derive(shared)
        self.channels[sid] = Channel(sid, okm[:32], okm[32:])
        self._gc()
        server_pub = server_private.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
        return {
            "ok": True,
            "sid": sid,
            "server_pub": _b64encode(server_pub),
            "ttl": SESSION_TTL,
        }

    def _gc(self) -> None:
        now = time.time()
        expired = [
            sid
            for sid, channel in self.channels.items()
            if now - channel.last_seen > SESSION_TTL
        ]
        for sid in expired:
            self.channels.pop(sid, None)
        if len(self.channels) > MAX_SESSIONS:
            ordered = sorted(self.channels.values(), key=lambda item: item.last_seen)
            for channel in ordered[: len(self.channels) - MAX_SESSIONS]:
                self.channels.pop(channel.sid, None)

    def get(self, sid: str | None) -> Channel | None:
        if not sid:
            return None
        channel = self.channels.get(sid)
        if channel is None:
            return None
        if time.time() - channel.last_seen > SESSION_TTL:
            self.channels.pop(sid, None)
            return None
        return channel

    def forget(self, sid: str | None) -> None:
        if sid:
            self.channels.pop(sid, None)

    # -- helpers -----------------------------------------------------------
    def open_json(self, sid: str, counter: int, blob: str) -> dict[str, Any]:
        channel = self.get(sid)
        if channel is None:
            raise ValueError("unknown channel")
        plain = channel.open(counter, blob)
        data = json.loads(plain.decode("utf-8") or "{}")
        if not isinstance(data, dict):
            raise ValueError("bad payload")
        return data

    def seal_json(self, sid: str, payload: Any) -> dict[str, Any]:
        channel = self.get(sid)
        if channel is None:
            raise ValueError("unknown channel")
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return {"sid": sid, "ct": channel.seal(raw)}
