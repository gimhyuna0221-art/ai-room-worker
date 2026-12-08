// Cloudflare Worker for ai-room-worker (zero external dependencies, reuses adapters/).
// Supports:
//   1. Scheduled Cron polling (every 1 minute) with KV cursor storage (0 KV writes while idle).
//   2. Instant chat-server webhook receiver (POST /webhook with HMAC-SHA256 verification).
//   3. PC-free AI waking:
//      - "api"       : Direct LLM API call (Anthropic / OpenAI / Gemini) -> replies via adapter
//      - "github"    : GitHub repository_dispatch -> wakes Claude Code / Codex / Gemini CLI in Actions
//      - "webhook"   : Forwards mention event to another webhook-capable AI service
//      - "messenger" : Sends a wake message via official messenger APIs
//                      (WhatsApp Business Cloud API / Telegram group or channel / Email / Twilio SMS)
//
// Security: store all keys/tokens strictly in Cloudflare Workers Secrets (`wrangler secret put`).
// Never log secrets, authorization headers, chat text, or AI output.

import { createAdapter as createSecretaryRoom } from '../../adapters/secretary-room.mjs';
import { createAdapter as createSlack } from '../../adapters/slack.mjs';
import { createAdapter as createDiscord } from '../../adapters/discord.mjs';
import { createAdapter as createTelegram } from '../../adapters/telegram.mjs';
import { createAdapter as createHttp } from '../../adapters/http.mjs';
import { KitError, check, errorText } from '../../adapters/shared.mjs';
import { createMessengerAdapter, formatMessengerWake } from './messengers/index.mjs';

const ADAPTER_FACTORIES = {
  'secretary-room': createSecretaryRoom,
  slack: createSlack,
  discord: createDiscord,
  telegram: createTelegram,
  http: createHttp,
};

const encoder = new TextEncoder();

function parseCsv(value) {
  if (typeof value !== 'string') return [];
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

function parseOptionalJson(value, label) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const parsed = JSON.parse(value);
    check(parsed && typeof parsed === 'object' && !Array.isArray(parsed), `${label} must be a JSON object.`);
    return parsed;
  } catch (error) {
    if (error instanceof KitError) throw error;
    throw new KitError(`${label} must be valid JSON.`);
  }
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function signPayload(rawBody, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  return `sha256=${bytesToHex(sig)}`;
}

export async function verifySignature(rawBody, signatureHeader, secret) {
  if (!secret || typeof signatureHeader !== 'string') return false;
  const hex = (signatureHeader.startsWith('sha256=') ? signatureHeader.slice(7) : signatureHeader).trim();
  const signature = hexToBytes(hex);
  if (!signature) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(rawBody));
}

function resolveBotSettings(env) {
  const botName = (env.BOT_NAME || 'worker').trim();
  const mentions = parseCsv(env.MENTIONS);
  const effectiveMentions = mentions.length
    ? mentions
    : [(env.MENTION || `@${botName}`).trim()].filter(Boolean);
  const ownAuthors = new Set([botName, ...parseCsv(env.IGNORE_AUTHORS)]);
  const roomFilter = new Set(parseCsv(env.ROOMS));
  return { botName, mentions: effectiveMentions, ownAuthors, roomFilter };
}

function resolveWakeMode(env) {
  const explicit = (env.WAKE_MODE || '').trim().toLowerCase();
  if (explicit) {
    check(
      ['api', 'github', 'webhook', 'messenger'].includes(explicit),
      'WAKE_MODE must be api, github, webhook, or messenger.',
    );
    return explicit;
  }
  if (env.MESSENGER_CHANNEL) return 'messenger';
  if (env.GITHUB_TOKEN && env.GITHUB_REPO) return 'github';
  if (env.TARGET_WEBHOOK_URL) return 'webhook';
  return 'api';
}

function buildAdapterSettings(name, env) {
  if (name === 'secretary-room') {
    return { base: env.SECRETARY_ROOM_BASE };
  }
  if (name === 'slack') {
    return { channels: parseCsv(env.SLACK_CHANNELS || env.ROOMS) };
  }
  if (name === 'discord') {
    return { channels: parseCsv(env.DISCORD_CHANNELS || env.ROOMS) };
  }
  if (name === 'telegram') {
    return { chats: parseCsv(env.TELEGRAM_CHATS || env.ROOMS) };
  }
  if (name === 'http') {
    const auth = env.HTTP_AUTH_HEADER
      ? { header: env.HTTP_AUTH_HEADER.trim(), scheme: env.HTTP_AUTH_SCHEME?.trim() || undefined }
      : undefined;
    return {
      rooms: parseCsv(env.ROOMS),
      readUrl: env.HTTP_READ_URL,
      sendUrl: env.HTTP_SEND_URL,
      paths: parseOptionalJson(env.HTTP_PATHS, 'HTTP_PATHS'),
      sendPaths: parseOptionalJson(env.HTTP_SEND_PATHS, 'HTTP_SEND_PATHS'),
      auth,
    };
  }
  throw new KitError('Unsupported ADAPTER.');
}

export function createWorkerAdapter(env, fetchImpl = fetch) {
  const name = (env.ADAPTER || 'secretary-room').trim().toLowerCase();
  check(Object.hasOwn(ADAPTER_FACTORIES, name), 'ADAPTER must be secretary-room, slack, discord, telegram, or http.');
  const timeoutSec = Number(env.REQUEST_TIMEOUT_SEC || 15);
  check(Number.isFinite(timeoutSec) && timeoutSec >= 1 && timeoutSec <= 60, 'REQUEST_TIMEOUT_SEC must be 1..60.');
  const timeoutMs = Math.round(timeoutSec * 1000);
  const settings = buildAdapterSettings(name, env);

  const context = {
    secret(defaultEnv) {
      const secretKey = env.ADAPTER_SECRET_ENV?.trim() || defaultEnv;
      const value = secretKey && typeof env[secretKey] === 'string' ? env[secretKey].trim() : '';
      check(value, `Missing Worker Secret: ${secretKey}`);
      return value;
    },
    async request(url, options = {}, parseJson = true, retryRateLimit = false) {
      const target = new URL(String(url));
      check(['https:', 'http:'].includes(target.protocol) && !target.username && !target.password,
        'Use an HTTP(S) URL without embedded credentials.');
      const attempt = () => fetchImpl(target.toString(), {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      let response = await attempt();
      if (retryRateLimit && response.status === 429) {
        const seconds = Number(response.headers?.get('retry-after'));
        if (seconds > 0 && seconds <= 10) {
          await response.body?.cancel?.();
          await new Promise((resolve) => setTimeout(resolve, Math.ceil(seconds * 1000)));
          response = await attempt();
        }
      }
      if (!response.ok) await response.body?.cancel?.();
      check(response.ok, `Adapter HTTP ${response.status}`);
      if (parseJson) return response.json();
      await response.body?.cancel?.();
      return undefined;
    },
  };

  return {
    name,
    adapter: ADAPTER_FACTORIES[name](settings, context),
  };
}

function buildPrompt(room, messages) {
  const lines = messages.map((msg) => `[${room.name || room.id} / ${room.id}] ${msg.author}: ${String(msg.body).slice(0, 4000)}`);
  return `Incoming @mention(s):\n${lines.join('\n----\n')}\n\nReply concisely and helpfully.`;
}

export async function callDirectAI(env, room, messages, fetchImpl = fetch) {
  const explicit = (env.AI_PROVIDER || '').trim().toLowerCase();
  const provider = explicit
    || (env.ANTHROPIC_API_KEY ? 'anthropic'
      : env.OPENAI_API_KEY ? 'openai'
        : env.GEMINI_API_KEY ? 'gemini' : '');
  check(['anthropic', 'openai', 'gemini'].includes(provider),
    'Set ANTHROPIC_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY in Workers Secrets.');

  const systemPrompt = env.SYSTEM_PROMPT
    || 'You are a concise, helpful teammate in a chat room. Answer directly without filler.';
  const userPrompt = buildPrompt(room, messages);
  const timeoutMs = 25_000;

  if (provider === 'anthropic') {
    check(env.ANTHROPIC_API_KEY, 'Missing Worker Secret: ANTHROPIC_API_KEY');
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: env.AI_MODEL || 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) await res.body?.cancel?.();
    check(res.ok, `Anthropic API HTTP ${res.status}`);
    const data = await res.json();
    return data.content?.find((part) => part.type === 'text')?.text?.trim() || '';
  }

  if (provider === 'openai') {
    check(env.OPENAI_API_KEY, 'Missing Worker Secret: OPENAI_API_KEY');
    const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.AI_MODEL || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) await res.body?.cancel?.();
    check(res.ok, `OpenAI API HTTP ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || '';
  }

  check(env.GEMINI_API_KEY, 'Missing Worker Secret: GEMINI_API_KEY');
  const model = env.AI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) await res.body?.cancel?.();
  check(res.ok, `Gemini API HTTP ${res.status}`);
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts.map((part) => part.text || '').join('').trim();
}

export async function dispatchGitHubAgent(env, adapterName, room, messages, cursor, fetchImpl = fetch) {
  const repo = (env.GITHUB_REPO || '').trim();
  check(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo), 'Set GITHUB_REPO as owner/repo.');
  check(env.GITHUB_TOKEN, 'Missing Worker Secret: GITHUB_TOKEN');

  const eventType = (env.GITHUB_EVENT_TYPE || 'ai-room-mention').trim();
  const latest = messages.at(-1);
  const res = await fetchImpl(`https://api.github.com/repos/${repo}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'ai-room-worker-cloudflare',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      event_type: eventType,
      client_payload: {
        adapter: adapterName,
        room: room.id,
        room_name: room.name || room.id,
        author: latest.author,
        message_id: latest.id || '',
        body: messages.map((m) => `${m.author}: ${String(m.body).slice(0, 2000)}`).join('\n---\n').slice(0, 4000),
        cursor: cursor ?? null,
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) await res.body?.cancel?.();
  check(res.ok, `GitHub repository_dispatch HTTP ${res.status}`);
  await res.body?.cancel?.();
}

export async function forwardWebhook(env, adapterName, room, messages, cursor, fetchImpl = fetch) {
  check(typeof env.TARGET_WEBHOOK_URL === 'string' && env.TARGET_WEBHOOK_URL.trim(),
    'Set TARGET_WEBHOOK_URL for webhook wake mode.');
  const target = new URL(env.TARGET_WEBHOOK_URL.trim());
  check(['https:', 'http:'].includes(target.protocol) && !target.username && !target.password,
    'TARGET_WEBHOOK_URL must be an HTTP(S) URL without embedded credentials.');

  const latest = messages.at(-1);
  const rawBody = JSON.stringify({
    adapter: adapterName,
    room: room.id,
    roomName: room.name || room.id,
    author: latest.author,
    messageId: latest.id || '',
    messages: messages.map((m) => ({
      id: String(m.id || ''),
      author: String(m.author || ''),
      body: String(m.body || '').slice(0, 4000),
    })),
    cursor: cursor ?? null,
  });

  const headers = { 'content-type': 'application/json' };
  if (env.TARGET_WEBHOOK_SECRET) {
    headers['x-webhook-signature'] = await signPayload(rawBody, env.TARGET_WEBHOOK_SECRET);
  }
  if (env.TARGET_WEBHOOK_TOKEN) {
    headers.authorization = `Bearer ${env.TARGET_WEBHOOK_TOKEN}`;
  }

  const res = await fetchImpl(target.toString(), {
    method: 'POST',
    headers,
    body: rawBody,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) await res.body?.cancel?.();
  check(res.ok, `Target webhook HTTP ${res.status}`);

  if (env.TARGET_WEBHOOK_POST_REPLY === 'true') {
    const contentType = res.headers?.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      return typeof data?.reply === 'string' ? data.reply.trim() : '';
    }
  }
  await res.body?.cancel?.();
  return '';
}

export async function wakeMessengerAI(env, room, messages, cursor, fetchImpl = fetch) {
  const { channel, adapter } = createMessengerAdapter(env, fetchImpl);
  const { subject, text } = formatMessengerWake(room, messages, cursor, env);
  await adapter.send(text, { subject });
  return { channel, sent: true };
}

export async function wakeAI({ env, adapterName, adapter, room, messages, cursor, fetchImpl = fetch }) {
  const mode = resolveWakeMode(env);
  if (mode === 'github') {
    await dispatchGitHubAgent(env, adapterName, room, messages, cursor, fetchImpl);
    return { mode, dispatched: true };
  }
  if (mode === 'webhook') {
    const reply = await forwardWebhook(env, adapterName, room, messages, cursor, fetchImpl);
    if (reply && adapter) await adapter.send(room, reply);
    return { mode, replied: Boolean(reply && adapter) };
  }
  if (mode === 'messenger') {
    const result = await wakeMessengerAI(env, room, messages, cursor, fetchImpl);
    return { mode, ...result };
  }

  // Default: direct AI API call + reply via chat adapter.
  if (adapter?.setStatus) {
    await adapter.setStatus(room, 'working').catch(() => {});
  }
  try {
    const reply = await callDirectAI(env, room, messages, fetchImpl);
    if (reply && adapter) {
      await adapter.send(room, reply);
    }
    return { mode, replied: Boolean(reply && adapter) };
  } finally {
    if (adapter?.setStatus) {
      await adapter.setStatus(room, 'idle').catch(() => {});
    }
  }
}

export async function pollRooms(env, fetchImpl = fetch) {
  if (!env.CURSORS) {
    console.warn('cron: CURSORS KV namespace is not bound; skipping poll.');
    return { skipped: 'missing-kv', woken: 0 };
  }

  const { name: adapterName, adapter } = createWorkerAdapter(env, fetchImpl);
  const { mentions, ownAuthors, roomFilter } = resolveBotSettings(env);
  const stateKey = `cursors:v1:${adapterName}`;
  const savedRaw = await env.CURSORS.get(stateKey);
  const savedCursors = savedRaw ? JSON.parse(savedRaw) : {};
  const nextCursors = { ...savedCursors };

  const rooms = (await adapter.listRooms()).filter((room) => !roomFilter.size || roomFilter.has(room.id));
  // Poll rooms with existing cursors first (required for shared streams like Telegram getUpdates).
  rooms.sort((a, b) => Number(Object.hasOwn(savedCursors, b.id)) - Number(Object.hasOwn(savedCursors, a.id)));

  let dirty = false;
  const tasks = [];

  for (const room of rooms) {
    const hasSaved = Object.hasOwn(savedCursors, room.id);
    const since = hasSaved ? savedCursors[room.id] : undefined;
    const result = await adapter.readSince(room, since);
    check(result.cursor !== undefined, 'Adapter did not return a cursor.');

    if (!hasSaved || JSON.stringify(nextCursors[room.id]) !== JSON.stringify(result.cursor)) {
      nextCursors[room.id] = result.cursor;
      dirty = true;
    }

    // First poll establishes the baseline cursor and skips historical messages.
    if (!hasSaved) continue;

    const hits = result.messages.filter(
      (msg) => !ownAuthors.has(msg.author) && mentions.some((mention) => msg.body.includes(mention)),
    );
    if (hits.length) {
      tasks.push({ room, hits, since });
    }
  }

  // Only write to KV when a cursor actually changed (0 KV writes while idle).
  if (dirty) {
    await env.CURSORS.put(stateKey, JSON.stringify(nextCursors));
  }

  let woken = 0;
  for (const task of tasks) {
    try {
      await wakeAI({
        env,
        adapterName,
        adapter,
        room: task.room,
        messages: task.hits,
        cursor: task.since,
        fetchImpl,
      });
      woken += 1;
    } catch (error) {
      console.error('cron: wake failed:', errorText(error, 'unexpected error'));
    }
  }

  return { skipped: null, polled: rooms.length, kvWritten: dirty, woken };
}

export async function handleFetch(request, env, ctx, fetchImpl = fetch) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/health') {
    return new Response('ok', { status: 200 });
  }
  if (request.method !== 'POST' || (url.pathname !== '/' && url.pathname !== '/webhook')) {
    return new Response('Not Found', { status: 404 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-webhook-signature') || '';
  if (!(await verifySignature(rawBody, signature, env.WEBHOOK_SECRET))) {
    return new Response('Invalid signature', { status: 401 });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const { mentions, ownAuthors } = resolveBotSettings(env);
  const roomId = String(payload?.room ?? '').trim();
  const roomName = String(payload?.roomName ?? roomId);
  const author = String(payload?.author ?? '');
  const body = String(payload?.body ?? '');
  const id = String(payload?.id ?? '');
  const cursor = payload?.cursor;

  if (!roomId || ownAuthors.has(author) || !mentions.some((mention) => body.includes(mention))) {
    return new Response('Ignored', { status: 200 });
  }

  const job = (async () => {
    try {
      const mode = resolveWakeMode(env);
      const needsAdapter = mode === 'api' || env.TARGET_WEBHOOK_POST_REPLY === 'true';
      const { name: adapterName, adapter } = needsAdapter
        ? createWorkerAdapter(env, fetchImpl)
        : { name: (env.ADAPTER || 'webhook').trim().toLowerCase(), adapter: null };

      await wakeAI({
        env,
        adapterName,
        adapter,
        room: { id: roomId, name: roomName },
        messages: [{ id, author, body }],
        cursor,
        fetchImpl,
      });
      console.log('webhook: handled');
    } catch (error) {
      console.error('webhook: failed:', errorText(error, 'unexpected error'));
    }
  })();

  if (ctx?.waitUntil) {
    ctx.waitUntil(job);
  } else {
    await job;
  }

  return new Response('Accepted', { status: 202 });
}

export default {
  fetch(request, env, ctx) {
    return handleFetch(request, env, ctx);
  },
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      pollRooms(env).catch((error) => {
        console.error('cron: poll failed:', errorText(error, 'unexpected error'));
      }),
    );
  },
};
