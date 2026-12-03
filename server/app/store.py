"""Small SQLite store for chat history."""

from __future__ import annotations

import asyncio
import json
import sqlite3
import time
from pathlib import Path
from typing import Any


SCHEMA = """
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    direction TEXT NOT NULL,
    sender_id TEXT,
    sender_name TEXT,
    segments TEXT NOT NULL,
    onebot_message_id TEXT,
    onebot_event TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);
CREATE INDEX IF NOT EXISTS idx_messages_onebot_id ON messages(onebot_message_id);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def _row_to_message(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "direction": row["direction"],
        "sender": {
            "id": row["sender_id"] or "",
            "name": row["sender_name"] or "",
        },
        "segments": json.loads(row["segments"] or "[]"),
        "status": row["status"],
        "time": row["created_at"],
        "onebot_message_id": row["onebot_message_id"],
    }


class Store:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA synchronous=NORMAL")
        self._conn.executescript(SCHEMA)
        # A send that was in flight when the process stopped can never finish.
        self._conn.execute(
            "UPDATE messages SET status = 'failed' WHERE status = 'sending'"
        )
        self._conn.commit()
        self._lock = asyncio.Lock()

    def close(self) -> None:
        self._conn.close()

    async def add(
        self,
        direction: str,
        sender_id: str,
        sender_name: str,
        segments: list[dict[str, Any]],
        onebot_message_id: str | None,
        onebot_event: str | None,
        status: str = "sent",
        created_at: float | None = None,
    ) -> dict[str, Any]:
        created = created_at if created_at is not None else time.time()
        async with self._lock:
            cursor = self._conn.execute(
                """
                INSERT INTO messages
                    (direction, sender_id, sender_name, segments,
                     onebot_message_id, onebot_event, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    direction,
                    sender_id,
                    sender_name,
                    json.dumps(segments, ensure_ascii=False),
                    onebot_message_id,
                    onebot_event,
                    status,
                    created,
                ),
            )
            self._conn.commit()
            row = self._conn.execute(
                "SELECT * FROM messages WHERE id = ?", (cursor.lastrowid,)
            ).fetchone()
        if row is None:  # pragma: no cover - sqlite just inserted it
            raise RuntimeError("message not found after insert")
        return _row_to_message(row)

    async def recent(self, limit: int = 200) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 1000))
        async with self._lock:
            rows = self._conn.execute(
                """
                SELECT * FROM (
                    SELECT * FROM messages ORDER BY id DESC LIMIT ?
                ) ORDER BY id ASC
                """,
                (limit,),
            ).fetchall()
        return [_row_to_message(row) for row in rows]

    async def get_by_onebot_id(self, message_id: str) -> dict[str, Any] | None:
        async with self._lock:
            row = self._conn.execute(
                "SELECT * FROM messages WHERE onebot_message_id = ? ORDER BY id DESC LIMIT 1",
                (str(message_id),),
            ).fetchone()
        if row is None:
            return None
        message = _row_to_message(row)
        if row["onebot_event"]:
            try:
                message["onebot_event"] = json.loads(row["onebot_event"])
            except json.JSONDecodeError:
                message["onebot_event"] = None
        else:
            message["onebot_event"] = None
        return message

    async def get_by_id(self, local_id: int) -> dict[str, Any] | None:
        async with self._lock:
            row = self._conn.execute(
                "SELECT * FROM messages WHERE id = ?", (int(local_id),)
            ).fetchone()
        if row is None:
            return None
        message = _row_to_message(row)
        if row["onebot_event"]:
            try:
                message["onebot_event"] = json.loads(row["onebot_event"])
            except json.JSONDecodeError:
                message["onebot_event"] = None
        else:
            message["onebot_event"] = None
        return message

    async def update_status(self, local_id: int, status: str) -> None:
        async with self._lock:
            self._conn.execute(
                "UPDATE messages SET status = ? WHERE id = ?", (status, int(local_id))
            )
            self._conn.commit()

    async def get_settings(self) -> dict[str, str]:
        async with self._lock:
            rows = self._conn.execute("SELECT key, value FROM settings").fetchall()
        return {row["key"]: row["value"] for row in rows}

    async def set_setting(self, key: str, value: str) -> None:
        async with self._lock:
            self._conn.execute(
                """
                INSERT INTO settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (key, value),
            )
            self._conn.commit()

    async def delete_setting(self, key: str) -> None:
        async with self._lock:
            self._conn.execute("DELETE FROM settings WHERE key = ?", (key,))
            self._conn.commit()
