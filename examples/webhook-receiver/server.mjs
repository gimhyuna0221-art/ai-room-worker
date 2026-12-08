// Node.js >= 18 instant @mention webhook receiver (Replit / VPS / Docker, zero dependencies).
// Store all keys in environment variables or platform Secrets (never commit or log them).
//
// Required env:
//   WEBHOOK_SECRET     - shared HMAC-SHA256 secret from the chat server
//   ANTHROPIC_API_KEY  - or OPENAI_API_KEY
// Optional env:
//   PORT               - default 3000
//   BOT_NAME           - default "worker"
//   MENTION            - default "@<BOT_NAME>"
//   AI_PROVIDER        - "anthropic" | "openai"
//   AI_MODEL           - model name override
//   REPLY_URL          - HTTP endpoint to post the AI reply back to the chat room
//   REPLY_AUTH_TOKEN   - optional token for REPLY_URL
//   REPLY_AUTH_HEADER  - default "authorization" (uses Bearer) or e.g. "x-key"

import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BODY_BYTES = 64 * 1024;
const PORT = Number(process.env.PORT || 3000);
const BOT_NAME = process.env.BOT_NAME || 'worker';
const MENTION = process.env.MENTION || `@${BOT_NAME}`;

export function verifySignature(rawBody, signatureHeader, secret) {
  if (!secret || typeof signatureHeader !== 'string') return false;
  const hex = (signatureHeader.startsWith('sha256=') ? signatureHeader.slice(7) : signatureHeader).trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(hex, 'hex');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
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

async function askCloudAI(message) {
  const prompt = `Room: ${message.room}\nFrom: ${message.author}\nMessage: ${message.body}`;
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
  const headers = { 'content-type': 'application/json' };
  if (process.env.REPLY_AUTH_TOKEN) {
    const headerName = process.env.REPLY_AUTH_HEADER || 'authorization';
    headers[headerName] = headerName.toLowerCase() === 'authorization'
      ? `Bearer ${process.env.REPLY_AUTH_TOKEN}`
      : process.env.REPLY_AUTH_TOKEN;
  }
  const textField = process.env.REPLY_TEXT_FIELD || 'text';
  const res = await fetch(process.env.REPLY_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ room, [textField]: text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`reply HTTP ${res.status}`);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') {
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

    const signature = req.headers['x-webhook-signature'];
    if (!verifySignature(rawBody, Array.isArray(signature) ? signature[0] : signature, process.env.WEBHOOK_SECRET)) {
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

    // Respond immediately so the chat server does not time out while waiting for the AI.
    res.writeHead(202);
    res.end('Accepted');

    (async () => {
      try {
        const reply = await askCloudAI({ room, author, body });
        await postReply(room, reply);
        console.log('webhook: replied');
      } catch (error) {
        // Log only safe status/error text — never keys, headers, or chat content.
        console.error('webhook: failed', error instanceof Error ? error.message : 'unknown');
      }
    })();
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.WEBHOOK_SECRET) {
    console.error('Set WEBHOOK_SECRET before starting the webhook receiver.');
    process.exit(1);
  }
  createServer().listen(PORT, '0.0.0.0', () => {
    console.log(`webhook receiver listening on port ${PORT}`);
  });
}
