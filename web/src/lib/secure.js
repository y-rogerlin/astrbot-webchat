/**
 * Application-layer encryption for the browser <-> server channel.
 *
 * Threat model: a passive eavesdropper on plain HTTP. Each tab does an
 * ephemeral X25519 handshake and then exchanges ChaCha20-Poly1305 envelopes.
 * An active man-in-the-middle is out of scope (the page itself is served over
 * plain HTTP); use HTTPS if that matters.
 *
 * WebCrypto is unavailable on http:// origins, hence the @noble JS fallback.
 */
import { x25519 } from '@noble/curves/ed25519.js';
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const HKDF_INFO = encoder.encode('webchat-e2e-v1');

let channel = null;
let lastHandshakeMs = 0;

/** Milliseconds spent in the last X25519 handshake (0 when not yet done). */
export function handshakeMs() {
  return lastHandshakeMs;
}
let pending = null;
let required = null;
let requiredPromise = null;

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function encryptionRequired() {
  if (required !== null) return required;
  if (!requiredPromise) {
    requiredPromise = fetch('/api/crypto', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => {
        required = Boolean(data && data.required);
        return required;
      })
      .catch(() => {
        required = true;
        return true;
      });
  }
  return requiredPromise;
}

export function channelActive() {
  return channel !== null;
}

export function resetChannel() {
  channel = null;
  pending = null;
}

async function ensureChannel() {
  if (channel) return channel;
  if (!pending) {
    pending = (async () => {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : 0;
      const secret = x25519.utils.randomSecretKey();
      const publicKey = x25519.getPublicKey(secret);
      const response = await fetch('/api/handshake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_pub: toBase64(publicKey) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || '加密握手失败');
      }
      const shared = x25519.getSharedSecret(secret, fromBase64(data.server_pub));
      const okm = hkdf(sha256, shared, encoder.encode(data.sid), HKDF_INFO, 64);
      channel = {
        sid: data.sid,
        c2s: okm.slice(0, 32),
        s2c: okm.slice(32),
        counter: 0,
      };
      if (typeof performance !== 'undefined') {
        lastHandshakeMs = Math.round(performance.now() - startedAt);
      }
      return channel;
    })().finally(() => {
      pending = null;
    });
  }
  return pending;
}

function sealRequest(payload) {
  const current = channel;
  current.counter += 1;
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(payload ?? {}));
  const cipher = chacha20poly1305(current.c2s, nonce).encrypt(plain);
  const blob = new Uint8Array(nonce.length + cipher.length);
  blob.set(nonce, 0);
  blob.set(cipher, nonce.length);
  return {
    sid: current.sid,
    n: current.counter,
    ct: toBase64(blob),
  };
}

function openResponse(data) {
  if (!channel || !data || data.sid !== channel.sid || !data.ct) return null;
  const raw = fromBase64(data.ct);
  const plain = chacha20poly1305(channel.s2c, raw.slice(0, 12)).decrypt(
    raw.slice(12)
  );
  return JSON.parse(decoder.decode(plain));
}

function asResponse(origin, data) {
  return {
    ok: origin.ok,
    status: origin.status,
    data,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

/**
 * Drop-in replacement for fetch() on /api routes: encrypts JSON bodies and
 * decrypts JSON responses. Multipart uploads stay plaintext (images), but the
 * JSON reply is still encrypted.
 */
export async function apiFetch(path, options = {}) {
  const mustEncrypt = await encryptionRequired();
  if (!mustEncrypt) {
    const response = await fetch(path, options);
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) return response;
    const data = await response.json().catch(() => null);
    return asResponse(response, data);
  }

  const perform = async () => {
    await ensureChannel();
    const headers = new Headers(options.headers || {});
    const method = (options.method || 'GET').toUpperCase();
    const isForm = options.body instanceof FormData;
    let body = options.body;

    if (method === 'GET' || method === 'HEAD' || isForm) {
      headers.set('X-SC-Sid', channel.sid);
    } else {
      const payload =
        typeof body === 'string' ? JSON.parse(body) : body || {};
      body = JSON.stringify(sealRequest(payload));
      headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(path, { ...options, method, headers, body });
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) return response;
    const envelope = await response.json().catch(() => null);
    const plain = openResponse(envelope);
    return asResponse(response, plain ?? envelope);
  };

  try {
    return await perform();
  } catch (error) {
    resetChannel();
    return perform();
  }
}

/** WebSocket URL bound to the current encryption channel. */
export async function socketUrl() {
  const mustEncrypt = await encryptionRequired();
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const base = scheme + '://' + window.location.host + '/ws';
  if (!mustEncrypt) return base;
  const current = await ensureChannel();
  return base + '?sid=' + encodeURIComponent(current.sid);
}

export function encodeFrame(payload) {
  if (!channel) return JSON.stringify(payload);
  return JSON.stringify(sealRequest(payload));
}

export function decodeFrame(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return null;
  }
  if (!channel || !parsed || parsed.sid !== channel.sid) {
    // Plaintext control frame (e.g. crypto disabled) or a stale channel.
    return parsed && !parsed.ct ? parsed : null;
  }
  try {
    return openResponse(parsed);
  } catch (error) {
    return null;
  }
}
