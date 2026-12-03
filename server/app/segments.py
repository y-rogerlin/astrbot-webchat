"""OneBot v11 message segment helpers.

The frontend uses a small, normalized segment schema:

    {"type": "text", "text": "..."}
    {"type": "image", "url": "...", "web_url": "...", "alt": "..."}
    {"type": "face", "id": "13", "emoji": "😁"}
    {"type": "at", "qq": "10001", "name": "网页用户"}
    {"type": "reply", "id": "123", "text": "...", "sender": "..."}
    {"type": "forward", "title": "聊天记录", "nodes": [{"name": "...", "segments": [...]}]}
    {"type": "unsupported", "label": "[语音]"}

Only plain text and images are sent from the web UI.  Everything else is
rendered read-only.
"""

from __future__ import annotations

import base64
import re
from typing import Any

# Classic QQ face ids used by OneBot v11.  The ids are not stable across every
# client implementation, so unknown ids fall back to a generic smiley.
FACE_EMOJI: dict[str, str] = {
    "0": "😮", "1": "😒", "2": "😍", "3": "😳", "4": "😎", "5": "😭",
    "6": "😊", "7": "🤐", "8": "😴", "9": "😭", "10": "😅", "11": "😡",
    "12": "😜", "13": "😁", "14": "🙂", "15": "😞", "16": "😎", "17": "❤️",
    "18": "👏", "19": "🙏", "20": "👍", "21": "🤪", "22": "😂", "23": "🤦",
    "24": "🤓", "25": "✌️", "26": "🍉", "27": "💪", "28": "😓", "29": "😱",
    "30": "😏", "31": "🐶", "32": "👌", "33": "🤕", "34": "😲", "35": "💪",
    "36": "😓", "37": "😱", "38": "😏", "39": "🐶", "40": "👌", "41": "🤕",
    "42": "😲", "43": "🙄", "44": "😆", "45": "🤔", "46": "😴", "47": "🤫",
    "48": "😤", "49": "🥺", "50": "🤢", "51": "😷", "52": "😳", "53": "😭",
    "54": "😰", "55": "😵", "56": "🤯", "57": "😨", "58": "😔", "59": "😑",
    "60": "😬", "61": "🤭", "62": "😶", "63": "😲", "64": "🥳", "65": "😇",
    "66": "🤠", "67": "😈", "68": "👻", "69": "💀", "70": "🤖", "71": "🎃",
    "72": "😺", "73": "😸", "74": "😹", "75": "😻", "76": "😼", "77": "😽",
    "78": "🙀", "79": "😿", "80": "😾", "81": "🙈", "82": "🙉", "83": "🙊",
    "84": "💋", "85": "💘", "86": "💔", "87": "💯", "88": "🔥", "89": "⭐",
    "90": "🌙", "91": "☀️", "92": "🍀", "93": "🌹", "94": "🎉", "95": "🎁",
    "96": "🧧", "97": "🍺", "98": "🍻", "99": "☕",
}

UNSUPPORTED_LABELS: dict[str, str] = {
    "record": "语音",
    "video": "视频",
    "file": "文件",
    "json": "卡片消息",
    "xml": "卡片消息",
    "poke": "戳一戳",
    "dice": "骰子",
    "rps": "猜拳",
    "music": "音乐",
    "share": "分享",
    "contact": "名片",
    "location": "位置",
    "markdown": "Markdown",
    "mface": "表情包",
}

IMAGE_NAME_RE = re.compile(r"^[a-f0-9]{32}\.(?:png|jpg|jpeg|gif|webp|bmp)$")


def _data(segment: dict[str, Any]) -> dict[str, Any]:
    value = segment.get("data")
    return value if isinstance(value, dict) else {}


def _sniff_base64_mime(payload: str) -> str:
    try:
        head = base64.b64decode(payload[:96], validate=False)[:16]
    except Exception:
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG"):
        return "image/png"
    if head.startswith(b"GIF8"):
        return "image/gif"
    if head.startswith(b"RIFF") and head[8:12] == b"WEBP":
        return "image/webp"
    if head.startswith(b"BM"):
        return "image/bmp"
    return "image/png"


def _web_image(src: str) -> str | None:
    """Return a browser-usable URL for an image reference, if possible."""
    if not src:
        return None
    if src.startswith("base64://"):
        payload = src[len("base64://") :]
        mime = _sniff_base64_mime(payload)
        return f"data:{mime};base64," + payload
    if src.startswith("data:image/"):
        return src
    if src.startswith("http://") or src.startswith("https://"):
        return src
    # file:// and bare container paths are not reachable from the browser.
    return None


def _normalize_image(data: dict[str, Any]) -> dict[str, Any]:
    file = str(data.get("file") or "")
    url = str(data.get("url") or "")
    src = url or file
    return {
        "type": "image",
        "url": src,
        "file": file,
        "path": str(data.get("path") or ""),
        "web_url": _web_image(src),
        "alt": str(data.get("summary") or data.get("name") or "图片"),
    }


def _normalize_face(data: dict[str, Any]) -> dict[str, Any]:
    face_id = str(data.get("id") or data.get("face_id") or "")
    return {
        "type": "face",
        "id": face_id,
        "emoji": FACE_EMOJI.get(face_id, "🙂"),
    }


def _normalize_forward(data: dict[str, Any]) -> dict[str, Any]:
    raw_nodes = data.get("messages") or data.get("nodes") or data.get("content") or []
    if isinstance(raw_nodes, dict):
        raw_nodes = [raw_nodes]
    nodes: list[dict[str, Any]] = []
    if isinstance(raw_nodes, list):
        for node in raw_nodes:
            if not isinstance(node, dict):
                continue
            node_data = node.get("data") if isinstance(node.get("data"), dict) else node
            name = str(
                node_data.get("nickname")
                or node_data.get("name")
                or node_data.get("user_id")
                or "消息"
            )
            nodes.append(
                {
                    "name": name,
                    "segments": normalize_message(node_data.get("content")),
                }
            )
    return {
        "type": "forward",
        "title": str(data.get("title") or "聊天记录"),
        "nodes": nodes,
    }


def _merge_text(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    for segment in segments:
        if (
            segment.get("type") == "text"
            and merged
            and merged[-1].get("type") == "text"
        ):
            merged[-1]["text"] = str(merged[-1].get("text", "")) + str(
                segment.get("text", "")
            )
        else:
            merged.append(segment)
    return merged


def normalize_message(message: Any) -> list[dict[str, Any]]:
    """Convert an OneBot message (array or string) to normalized segments."""
    if isinstance(message, str):
        return [{"type": "text", "text": message}] if message else []
    if not isinstance(message, list):
        return []

    result: list[dict[str, Any]] = []
    for raw in message:
        if isinstance(raw, str):
            result.append({"type": "text", "text": raw})
            continue
        if not isinstance(raw, dict):
            continue
        seg_type = str(raw.get("type") or "")
        data = _data(raw)
        if seg_type == "text":
            text = str(data.get("text") or "")
            if text:
                result.append({"type": "text", "text": text})
        elif seg_type == "image":
            result.append(_normalize_image(data))
        elif seg_type == "face":
            result.append(_normalize_face(data))
        elif seg_type == "at":
            result.append(
                {
                    "type": "at",
                    "qq": str(data.get("qq") or ""),
                    "name": str(data.get("name") or data.get("qq") or ""),
                }
            )
        elif seg_type == "reply":
            result.append(
                {
                    "type": "reply",
                    "id": str(data.get("id") or ""),
                    "text": "",
                    "sender": "",
                }
            )
        elif seg_type == "forward":
            result.append(_normalize_forward(data))
        elif seg_type == "node":
            result.append(_normalize_forward({"messages": [raw]}))
        else:
            label = UNSUPPORTED_LABELS.get(seg_type)
            if label is None:
                label = f"[{seg_type or '未知消息'}]"
            result.append({"type": "unsupported", "label": label})
    return _merge_text(result)


def flatten_text(segments: list[dict[str, Any]]) -> str:
    """A readable one-line-ish summary, used for quotes and raw_message."""
    parts: list[str] = []
    for segment in segments:
        kind = segment.get("type")
        if kind == "text":
            parts.append(str(segment.get("text") or ""))
        elif kind == "image":
            parts.append("[图片]")
        elif kind == "face":
            parts.append(str(segment.get("emoji") or "[表情]"))
        elif kind == "at":
            parts.append("@" + str(segment.get("name") or segment.get("qq") or ""))
        elif kind == "reply":
            continue
        elif kind == "forward":
            parts.append("[聊天记录]")
        else:
            parts.append(str(segment.get("label") or "[消息]"))
    return "".join(parts)


def to_onebot_segments(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert normalized segments back to OneBot v11 array format."""
    result: list[dict[str, Any]] = []
    for segment in segments:
        kind = segment.get("type")
        if kind == "text":
            result.append({"type": "text", "data": {"text": segment.get("text", "")}})
        elif kind == "image" and segment.get("url"):
            result.append({"type": "image", "data": {"file": segment["url"]}})
        elif kind == "face":
            result.append({"type": "face", "data": {"id": segment.get("id", "")}})
        elif kind == "at":
            result.append(
                {
                    "type": "at",
                    "data": {
                        "qq": segment.get("qq", ""),
                        "name": segment.get("name", ""),
                    },
                }
            )
        elif kind == "reply":
            result.append({"type": "reply", "data": {"id": segment.get("id", "")}})
        elif kind == "forward":
            result.append(
                {"type": "text", "data": {"text": flatten_text([segment])}}
            )
    return result


def is_safe_image_name(name: str) -> bool:
    return bool(IMAGE_NAME_RE.match(name))
