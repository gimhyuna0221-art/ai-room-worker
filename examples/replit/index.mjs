// 24/7 Replit worker (Node.js 20+, zero dependencies).
// Supports instant signed webhooks (POST /webhook) and optional cursor polling (POLL_READ_URL).
// Store every token and API key in Replit Secrets (never commit or log them).

import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 3000);
const BOT_NAME = process.env.BOT_NAME || 'worker';
const MENTION = process.env.MENTION || `@${BOT_NAME}`;
const ROOM_ID = process.env.ROOM_ID || 'demo';
const INTERVAL_SEC = Math.max(5, Number(process.env.INTERVAL_SEC || 30));
const MAX_BODY_BYTES = 64 * 1024;

export function verifySignature(rawBody, signatureHeader, secret) {
  if (!secret || typeof signatureHeader !== 'string') return false;
  const hex = (signatureHeader.startsWith('sha256=') ? signatureHeader.slice(7) : signatureHeader).trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(hex, 'hex');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function authHeaders(tokenEnv = 'CHAT_AUTH_TOKEN') {
  const headers = { 'content-type': 'application/json' };
  const token = process.env[tokenEnv];
  if (token) {
    const headerName = process.env.CHAT_AUTH_HEADER || 'authorization';
    headers[headerName] = headerName.toLowerCase() === 'authorization' ? `Bearer ${token}` : token;
  }
  return headers;
}

async function askCloudAI(room, author, body) {
  const prompt = `Room: ${room}\nFrom: ${author}\nMessage: ${body}`;
  const provider = (process.env.AI_PROVIDER || (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'openai')).toLowerCase();

  if (provider === 'anthropic') {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('missing ANTHROPIC_API_KEY');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        system: process.env.SYSTEM_PROMPT || 'You are a concise teammate in a chat room. Answer briefly.',
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`anthropic HTTP ${res.status}`);
    const data = await res.json();
    return data.content?.find((part) => part.type === 'text')?.text?.trim() || '';
  }

  if (!process.env.OPENAI_API_KEY) throw new Error('missing OPENAI_API_KEY');
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: process.env.SYSTEM_PROMPT || 'You are a concise teammate in a chat room. Answer briefly.' },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`openai HTTP ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function postReply(room, text) {
  if (!process.env.REPLY_URL || !text) return;
  const textField = process.env.REPLY_TEXT_FIELD || 'text';
  const res = await fetch(process.env.REPLY_URL, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ room, [textField]: text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`reply HTTP ${res.status}`);
}

async function handleMention(room, author, body) {
  if (!room || author === BOT_NAME || !body.includes(MENTION)) return false;
  const reply = await askCloudAI(room, author, body);
  await postReply(room, reply);
  console.log('replied');
  return true;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (req.method !== 'POST' || url.pathname !== '/webhook') {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    let rawBody;
    try {
      rawBody = await readBody(req);
    } catch {
      res.writeHead(413);
      res.end('Payload Too Large');
      return;
    }

    const sig = req.headers['x-webhook-signature'];
    if (!verifySignature(rawBody, Array.isArray(sig) ? sig[0] : sig, process.env.WEBHOOK_SECRET)) {
      res.writeHead(401);
      res.end('Invalid signature');
      return;
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      res.writeHead(400);
      res.end('Invalid JSON');
      return;
    }

    const room = String(payload.room ?? '');
    const author = String(payload.author ?? '');
    const body = String(payload.body ?? '');
    if (!room || author === BOT_NAME || !body.includes(MENTION)) {
      res.writeHead(200);
      res.end('Ignored');
      return;
    }

    res.writeHead(202);
    res.end('Accepted');
    handleMention(room, author, body).catch((error) => {
      console.error('webhook error:', error instanceof Error ? error.message : 'unknown');
    });
  });
}

let cursor = undefined;
let polling = false;

async function pollOnce() {
  if (!process.env.POLL_READ_URL || polling) return;
  polling = true;
  try {
    const url = process.env.POLL_READ_URL
      .replace('{room}', encodeURIComponent(ROOM_ID))
      .replace('{cursor}', encodeURIComponent(cursor ?? ''));
    const res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`poll HTTP ${res.status}`);
    const data = await res.json();
    const isInitial = cursor === undefined;
    if (data.cursor !== undefined) cursor = String(data.cursor);
    if (isInitial) return; // Skip existing messages on first poll.

    for (const msg of data.messages ?? []) {
      await handleMention(ROOM_ID, String(msg.author ?? ''), String(msg.body ?? ''));
    }
  } catch (error) {
    // Log only safe status/error text — never keys, headers, or chat content.
    console.error('poll error:', error instanceof Error ? error.message : 'unknown');
  } finally {
    polling = false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, '0.0.0.0', () => {
    console.log(`replit worker listening on port ${PORT}`);
  });
  if (process.env.POLL_READ_URL) {
    pollOnce();
    setInterval(pollOnce, INTERVAL_SEC * 1000);
  }
}
