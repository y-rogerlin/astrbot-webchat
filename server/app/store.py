"""SQLite store: chat sessions, message history and shared settings."""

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
    session_id INTEGER NOT NULL DEFAULT 0,
    direction TEXT NOT NULL,
    sender_id TEXT,
    sender_name TEXT,
    segments TEXT NOT NULL,
    onebot_message_id TEXT,
    onebot_event TEXT,
    status TEXT NOT NULL DEFAULT 'sent',
    recalled INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);
CREATE INDEX IF NOT EXISTS idx_messages_onebot_id ON messages(onebot_message_id);
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    self_id INTEGER NOT NULL,
    ws_url TEXT NOT NULL,
    access_token TEXT NOT NULL DEFAULT '',
    user_id INTEGER NOT NULL,
    user_name TEXT NOT NULL DEFAULT '',
    bot_name TEXT NOT NULL DEFAULT '',
    avatar TEXT NOT NULL DEFAULT '',
    user_avatar TEXT NOT NULL DEFAULT '',
    last_read_id INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

SESSION_FIELDS = (
    "name",
    "self_id",
    "ws_url",
    "access_token",
    "user_id",
    "user_name",
    "bot_name",
)


def _row_to_message(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "session_id": row["session_id"],
        "direction": row["direction"],
        "sender": {
            "id": row["sender_id"] or "",
            "name": row["sender_name"] or "",
        },
        "segments": json.loads(row["segments"] or "[]"),
        "status": row["status"],
        "recalled": bool(row["recalled"]) if "recalled" in row.keys() else False,
        "time": row["created_at"],
        "onebot_message_id": row["onebot_message_id"],
    }


def _row_to_session(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "self_id": row["self_id"],
        "ws_url": row["ws_url"],
        "access_token": row["access_token"] or "",
        "user_id": row["user_id"],
        "user_name": row["user_name"] or "",
        "bot_name": row["bot_name"] or "",
        "avatar": row["avatar"] or "",
        "user_avatar": row["user_avatar"] or "",
        "last_read_id": row["last_read_id"] or 0,
        "created_at": row["created_at"],
    }


class Store:
    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA synchronous=NORMAL")
        self._conn.executescript(SCHEMA)
        self._migrate()
        # A send that was in flight when the process stopped can never finish.
        self._conn.execute(
            "UPDATE messages SET status = 'failed' WHERE status = 'sending'"
        )
        self._conn.commit()
        self._lock = asyncio.Lock()

    def _migrate(self) -> None:
        """Add session_id to databases created before sessions existed.

        The index must be created here rather than in SCHEMA: on an old database
        ``CREATE INDEX ... (session_id)`` would run before the column exists.
        """
        columns = {
            row["name"] for row in self._conn.execute("PRAGMA table_info(messages)")
        }
        if "session_id" not in columns:
            self._conn.execute(
                "ALTER TABLE messages ADD COLUMN session_id INTEGER NOT NULL DEFAULT 0"
            )
        if "recalled" not in columns:
            self._conn.execute(
                "ALTER TABLE messages ADD COLUMN recalled INTEGER NOT NULL DEFAULT 0"
            )
        self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id)"
        )

        session_columns = {
            row["name"] for row in self._conn.execute("PRAGMA table_info(sessions)")
        }
        if "avatar" not in session_columns:
            self._conn.execute(
                "ALTER TABLE sessions ADD COLUMN avatar TEXT NOT NULL DEFAULT ''"
            )
        if "user_avatar" not in session_columns:
            self._conn.execute(
                "ALTER TABLE sessions ADD COLUMN user_avatar TEXT NOT NULL DEFAULT ''"
            )
        if "last_read_id" not in session_columns:
            self._conn.execute(
                "ALTER TABLE sessions ADD COLUMN last_read_id INTEGER NOT NULL DEFAULT 0"
            )
            # Existing history is "already read": seed the watermark with the
            # newest message per session so the upgrade does not show hundreds
            # of unread badges.
            self._conn.execute(
                """
                UPDATE sessions
                SET last_read_id = COALESCE(
                    (SELECT MAX(id) FROM messages WHERE messages.session_id = sessions.id),
                    0
                )
                """
            )
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    # ------------------------------------------------------------------ sessions

    async def sessions(self) -> list[dict[str, Any]]:
        async with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM sessions ORDER BY id ASC"
            ).fetchall()
        return [_row_to_session(row) for row in rows]

    async def session(self, session_id: int) -> dict[str, Any] | None:
        async with self._lock:
            row = self._conn.execute(
                "SELECT * FROM sessions WHERE id = ?", (int(session_id),)
            ).fetchone()
        return _row_to_session(row) if row is not None else None

    async def create_session(
        self,
        name: str,
        self_id: int,
        ws_url: str,
        access_token: str,
        user_id: int,
        user_name: str,
        bot_name: str,
    ) -> int:
        async with self._lock:
            cursor = self._conn.execute(
                """
                INSERT INTO sessions
                    (name, self_id, ws_url, access_token, user_id, user_name,
                     bot_name, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    name,
                    int(self_id),
                    ws_url,
                    access_token,
                    int(user_id),
                    user_name,
                    bot_name,
                    time.time(),
                ),
            )
            self._conn.commit()
            return int(cursor.lastrowid or 0)

    async def update_session(self, session_id: int, fields: dict[str, Any]) -> None:
        updates = {k: v for k, v in fields.items() if k in SESSION_FIELDS}
        if not updates:
            return
        assignments = ", ".join(f"{key} = ?" for key in updates)
        values = list(updates.values())
        values.append(int(session_id))
        async with self._lock:
            self._conn.execute(
                f"UPDATE sessions SET {assignments} WHERE id = ?", values
            )
            self._conn.commit()

    async def delete_session(self, session_id: int) -> None:
        async with self._lock:
            self._conn.execute(
                "DELETE FROM messages WHERE session_id = ?", (int(session_id),)
            )
            self._conn.execute(
                "DELETE FROM sessions WHERE id = ?", (int(session_id),)
            )
            self._conn.commit()

    async def adopt_messages(self, session_id: int) -> int:
        """Attach orphaned history (pre-sessions databases) to a session."""
        async with self._lock:
            cursor = self._conn.execute(
                "UPDATE messages SET session_id = ? WHERE session_id = 0",
                (int(session_id),),
            )
            self._conn.commit()
            return int(cursor.rowcount or 0)

    async def set_avatar(self, session_id: int, name: str, slot: str = "bot") -> None:
        column = "user_avatar" if slot == "user" else "avatar"
        async with self._lock:
            self._conn.execute(
                f"UPDATE sessions SET {column} = ? WHERE id = ?",
                (name, int(session_id)),
            )
            self._conn.commit()

    async def set_last_read(self, session_id: int) -> int:
        """Mark everything in the session as read; returns the new watermark."""
        async with self._lock:
            row = self._conn.execute(
                "SELECT COALESCE(MAX(id), 0) AS top FROM messages WHERE session_id = ?",
                (int(session_id),),
            ).fetchone()
            top = int(row["top"] or 0)
            self._conn.execute(
                "UPDATE sessions SET last_read_id = ? WHERE id = ?",
                (top, int(session_id)),
            )
            self._conn.commit()
            return top

    async def summaries(self) -> dict[int, dict[str, Any]]:
        """Last message and unread bot-message count for every session."""
        async with self._lock:
            last_rows = self._conn.execute(
                """
                SELECT m.session_id, m.id, m.direction, m.segments, m.created_at
                FROM messages m
                WHERE m.id IN (SELECT MAX(id) FROM messages GROUP BY session_id)
                """
            ).fetchall()
            unread_rows = self._conn.execute(
                """
                SELECT m.session_id AS session_id, COUNT(*) AS unread
                FROM messages m
                JOIN sessions s ON s.id = m.session_id
                WHERE m.direction = 'bot' AND m.id > s.last_read_id
                GROUP BY m.session_id
                """
            ).fetchall()
        summaries: dict[int, dict[str, Any]] = {}
        for row in last_rows:
            try:
                segments = json.loads(row["segments"] or "[]")
            except json.JSONDecodeError:
                segments = []
            summaries[int(row["session_id"])] = {
                "last": {
                    "id": row["id"],
                    "direction": row["direction"],
                    "segments": segments,
                    "time": row["created_at"],
                },
                "unread": 0,
            }
        for row in unread_rows:
            summaries.setdefault(int(row["session_id"]), {"last": None, "unread": 0})
            summaries[int(row["session_id"])]["unread"] = int(row["unread"])
        return summaries

    # ------------------------------------------------------------------ messages

    async def add(
        self,
        session_id: int,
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
                    (session_id, direction, sender_id, sender_name, segments,
                     onebot_message_id, onebot_event, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(session_id),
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

    async def recent(self, session_id: int, limit: int = 200) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 1000))
        async with self._lock:
            rows = self._conn.execute(
                """
                SELECT * FROM (
                    SELECT * FROM messages
                    WHERE session_id = ?
                    ORDER BY id DESC LIMIT ?
                ) ORDER BY id ASC
                """,
                (int(session_id), limit),
            ).fetchall()
        return [_row_to_message(row) for row in rows]

    async def get_by_onebot_id(
        self, session_id: int, message_id: str
    ) -> dict[str, Any] | None:
        async with self._lock:
            row = self._conn.execute(
                """
                SELECT * FROM messages
                WHERE session_id = ? AND onebot_message_id = ?
                ORDER BY id DESC LIMIT 1
                """,
                (int(session_id), str(message_id)),
            ).fetchone()
        return self._with_event(row)

    async def get_by_id(self, local_id: int) -> dict[str, Any] | None:
        async with self._lock:
            row = self._conn.execute(
                "SELECT * FROM messages WHERE id = ?", (int(local_id),)
            ).fetchone()
        return self._with_event(row)

    @staticmethod
    def _with_event(row: sqlite3.Row | None) -> dict[str, Any] | None:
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

    async def recall_message(
        self, local_id: int, segments: list[dict[str, Any]]
    ) -> None:
        async with self._lock:
            self._conn.execute(
                "UPDATE messages SET recalled = 1, segments = ? WHERE id = ?",
                (json.dumps(segments, ensure_ascii=False), int(local_id)),
            )
            self._conn.commit()

    async def delete_message(self, local_id: int) -> None:
        async with self._lock:
            self._conn.execute("DELETE FROM messages WHERE id = ?", (int(local_id),))
            self._conn.commit()

    async def delete_messages(self, ids: list[int]) -> int:
        if not ids:
            return 0
        placeholders = ",".join("?" for _ in ids)
        async with self._lock:
            cursor = self._conn.execute(
                f"DELETE FROM messages WHERE id IN ({placeholders})",
                [int(value) for value in ids],
            )
            self._conn.commit()
            return int(cursor.rowcount or 0)

    # ------------------------------------------------------------------ settings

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
