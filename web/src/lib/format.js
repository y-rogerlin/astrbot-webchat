export function pad(value) {
  return String(value).padStart(2, '0');
}

export function formatTime(timestamp) {
  const date = new Date(timestamp * 1000);
  return pad(date.getHours()) + ':' + pad(date.getMinutes());
}

export function dayKey(timestamp) {
  const date = new Date(timestamp * 1000);
  return date.getFullYear() + '-' + date.getMonth() + '-' + date.getDate();
}

export function dayLabel(timestamp) {
  const date = new Date(timestamp * 1000);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = Math.round((today - target) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  return date.getMonth() + 1 + '月' + date.getDate() + '日';
}

/**
 * Centred timeline label, following the usual QQ/WeChat convention:
 * today -> "14:32", yesterday -> "昨天 14:32", this year -> "9月12日 14:32",
 * earlier -> "2025年9月12日 14:32".
 */
export function separatorLabel(timestamp) {
  const date = new Date(timestamp * 1000);
  const now = new Date();
  const time = formatTime(timestamp);
  const startOfDay = (value) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  if (days === 0) return time;
  if (days === 1) return '昨天 ' + time;
  if (date.getFullYear() === now.getFullYear()) {
    return date.getMonth() + 1 + '月' + date.getDate() + '日 ' + time;
  }
  return (
    date.getFullYear() +
    '年' +
    (date.getMonth() + 1) +
    '月' +
    date.getDate() +
    '日 ' +
    time
  );
}

export function previewText(segments) {
  const parts = [];
  for (const segment of segments || []) {
    if (!segment) continue;
    if (segment.type === 'text') parts.push(segment.text || '');
    else if (segment.type === 'image') parts.push('[图片]');
    else if (segment.type === 'face') parts.push(segment.emoji || '[表情]');
    else if (segment.type === 'at') parts.push('@' + (segment.name || segment.qq || ''));
    else if (segment.type === 'forward') parts.push('[聊天记录]');
    else if (segment.type === 'reply') continue;
    else parts.push(segment.label || '[消息]');
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

export function truncate(text, length) {
  if (!text) return '';
  return text.length > length ? text.slice(0, length) + '…' : text;
}

export function cn(...values) {
  return values.filter(Boolean).join(' ');
}
