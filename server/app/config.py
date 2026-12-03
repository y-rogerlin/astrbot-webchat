"""Runtime configuration, all values can be overridden by environment variables."""

from __future__ import annotations

import os
from pathlib import Path


def _int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


SELF_ID: int = _int("SELF_ID", 10000)
USER_ID: int = _int("USER_ID", 10001)
USER_NAME: str = os.environ.get("USER_NAME", "网页用户").strip() or "网页用户"
BOT_NAME: str = os.environ.get("BOT_NAME", "AstrBot").strip() or "AstrBot"

ONEBOT_WS_URL: str = os.environ.get("ONEBOT_WS_URL", "ws://astrbot:6199/ws").strip()
ONEBOT_ACCESS_TOKEN: str = os.environ.get("ONEBOT_ACCESS_TOKEN", "").strip()

WEBCHAT_PASSWORD: str = os.environ.get("WEBCHAT_PASSWORD", "change-me")
PORT: int = _int("PORT", 8090)
DATA_DIR: Path = Path(os.environ.get("DATA_DIR", "/data"))
THEME_DIR: Path = DATA_DIR / "theme"
ASTRBOT_DATA_DIR: Path = Path(os.environ.get("ASTRBOT_DATA_DIR", "/astrbot-data"))
ASTRBOT_DATA_PREFIX: str = os.environ.get("ASTRBOT_DATA_PREFIX", "/AstrBot/data").rstrip("/")
PUBLIC_BASE_URL: str = os.environ.get("PUBLIC_BASE_URL", "http://webchat:8090").rstrip("/")
MAX_UPLOAD_MB: int = _int("MAX_UPLOAD_MB", 10)
MAX_TEXT_LENGTH: int = _int("MAX_TEXT_LENGTH", 5000)
