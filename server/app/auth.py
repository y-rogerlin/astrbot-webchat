"""Password gate and signed cookie helpers."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time
from pathlib import Path
from typing import Any


class Auth:
    COOKIE = "webchat_auth"
    LOGIN_WINDOW = 600.0
    LOGIN_MAX_ATTEMPTS = 10

    def __init__(self, password: str, data_dir: Path, ttl_seconds: int = 30 * 86400) -> None:
        self.password = password
        self.ttl = ttl_seconds
        self._secret = self._load_secret(data_dir)
        self._attempts: dict[str, list[float]] = {}

    @staticmethod
    def _load_secret(data_dir: Path) -> bytes:
        data_dir.mkdir(parents=True, exist_ok=True)
        path = data_dir / "secret.key"
        if path.exists():
            value = path.read_bytes()
            if len(value) >= 32:
                return value
        value = secrets.token_bytes(32)
        path.write_bytes(value)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
        return value

    def _sign(self, timestamp: str) -> str:
        return hmac.new(
            self._secret, timestamp.encode("ascii"), hashlib.sha256
        ).hexdigest()

    def issue(self) -> str:
        timestamp = str(int(time.time()))
        return f"{timestamp}.{self._sign(timestamp)}"

    def verify(self, value: str | None) -> bool:
        if not value:
            return False
        try:
            timestamp, signature = value.split(".", 1)
            issued = int(timestamp)
        except (ValueError, TypeError):
            return False
        if issued + self.ttl <= int(time.time()):
            return False
        return hmac.compare_digest(signature, self._sign(timestamp))

    def media_token(self, name: str) -> str:
        return hmac.new(
            self._secret, ("media:" + name).encode("utf-8"), hashlib.sha256
        ).hexdigest()

    def verify_media_token(self, name: str, token: str | None) -> bool:
        if not token:
            return False
        return hmac.compare_digest(token, self.media_token(name))

    def check_password(self, password: str) -> bool:
        return hmac.compare_digest(
            password.encode("utf-8"), self.password.encode("utf-8")
        )

    def allow_attempt(self, ip: str) -> bool:
        now = time.time()
        record = self._attempts.get(ip)
        if record is None or now >= record[1]:
            self._attempts[ip] = [1.0, now + self.LOGIN_WINDOW]
            return True
        if record[0] >= self.LOGIN_MAX_ATTEMPTS:
            return False
        record[0] += 1
        return True

    def reset_attempts(self, ip: str) -> None:
        self._attempts.pop(ip, None)

    def is_authenticated(self, request: Any) -> bool:
        return self.verify(request.cookies.get(self.COOKIE))
