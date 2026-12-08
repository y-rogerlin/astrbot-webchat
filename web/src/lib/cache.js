// Local cache of recent messages so the UI paints instantly (and works
// offline-ish inside the Android shell). Server data always wins once loaded.
const LIMIT = 200;
const PREFIX = 'webchat-cache:';

function key(sessionId) {
  return PREFIX + String(sessionId);
}

export function readCache(sessionId) {
  if (!sessionId) return [];
  try {
    const raw = localStorage.getItem(key(sessionId));
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

export function writeCache(sessionId, messages) {
  if (!sessionId || !Array.isArray(messages)) return;
  try {
    localStorage.setItem(key(sessionId), JSON.stringify(messages.slice(-LIMIT)));
  } catch (error) {
    /* quota exceeded: drop the cache rather than break the UI */
    try {
      localStorage.removeItem(key(sessionId));
    } catch (ignored) {
      /* ignore */
    }
  }
}

export function clearCaches() {
  try {
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const name = localStorage.key(index);
      if (name && name.startsWith(PREFIX)) keys.push(name);
    }
    keys.forEach((name) => localStorage.removeItem(name));
  } catch (error) {
    /* ignore */
  }
}
