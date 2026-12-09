// telegramNotifier.js
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const DEFAULT_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const CRITICAL_CHAT_ID = process.env.TELEGRAM_CRITICAL_CHAT_ID || DEFAULT_CHAT_ID;

const DEDUP_TTL_MS = Number(process.env.TELEGRAM_DEDUP_TTL_MS) || 5 * 60 * 1000;
const TIMEOUT_MS = Number(process.env.TELEGRAM_TIMEOUT_MS) || 10_000;
const MAX_RETRY = Number(process.env.TELEGRAM_MAX_RETRY) || 3;

const dedupCache = new Map();

function assertConfig() {
  if (!BOT_TOKEN) throw new Error('[telegram] TELEGRAM_BOT_TOKEN belum diset');
  if (!DEFAULT_CHAT_ID) throw new Error('[telegram] TELEGRAM_CHAT_ID belum diset');
}

function apiUrl() {
  return `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
}

function shouldSend(key) {
  if (!key) return true;
  const now = Date.now();
  const last = dedupCache.get(key);
  if (last && now - last < DEDUP_TTL_MS) return false;
  dedupCache.set(key, now);
  return true;
}

// auto-cleanup biar Map nggak membengkak
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of dedupCache) {
    if (now - t > DEDUP_TTL_MS) dedupCache.delete(k);
  }
}, DEDUP_TTL_MS).unref?.();

async function sendTelegram({ text, chatId, parseMode = 'HTML' }) {
  assertConfig();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(apiUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const err = new Error(
        `Telegram ${res.status}: ${data?.description || 'unknown error'}`
      );
      err.status = res.status;
      err.retryAfter = data?.parameters?.retry_after;
      throw err;
    }

    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function sendWithRetry(payload) {
  let lastErr;

  for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
    try {
      return await sendTelegram(payload);
    } catch (err) {
      lastErr = err;

      if ([400, 401, 403, 404].includes(err.status)) break;

      const delay =
        err.status === 429 && err.retryAfter
          ? err.retryAfter * 1000
          : Math.min(1000 * 2 ** attempt, 10_000);

      await new Promise((r) => setTimeout(r, delay));
    }
  }

  throw lastErr;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function notify({ level = 'INFO', service = 'app', message, key, meta = {} }) {
  if (!shouldSend(key)) {
    console.log(`[telegram] skipped duplicate key=${key}`);
    return { skipped: true };
  }

  const chatId = level === 'CRITICAL' ? CRITICAL_CHAT_ID : DEFAULT_CHAT_ID;

  const lines = [
    `<b>[${escapeHtml(level)}]</b> <code>${escapeHtml(service)}</code>`,
    escapeHtml(message),
  ];
  if (Object.keys(meta).length) {
    lines.push(`<pre>${escapeHtml(JSON.stringify(meta, null, 2))}</pre>`);
  }
  const text = lines.join('\n');

  try {
    const result = await sendWithRetry({ text, chatId });
    console.log(
      `[telegram] sent level=${level} service=${service} key=${key ?? '-'}`
    );
    return result;
  } catch (err) {
    console.error(
      `[telegram] FAILED level=${level} service=${service} key=${key ?? '-'} err=${err.message}`
    );
    throw err;
  }
}

function __resetDedup() {
  dedupCache.clear();
}

module.exports = { notify, __resetDedup };