// Cloudflare Worker: instant @mention webhook receiver (zero dependencies).
// Secrets (set via `wrangler secret put`):
//   WEBHOOK_SECRET     - shared HMAC-SHA256 secret configured on the chat server
//   ANTHROPIC_API_KEY  - set this (or OPENAI_API_KEY) to call the cloud AI
//   OPENAI_API_KEY     - optional alternative to ANTHROPIC_API_KEY
//   REPLY_AUTH_TOKEN   - optional token sent in Authorization / X-Key header
// Plain vars (in wrangler.toml):
//   BOT_NAME, MENTION, REPLY_URL, AI_PROVIDER, AI_MODEL

const encoder = new TextEncoder();

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function verifySignature(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;
  const hex = signatureHeader.startsWith('sha256=') ? signatureHeader.slice(7) : signatureHeader;
  const signature = hexToBytes(hex.trim());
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

async function askCloudAI(env, message) {
  const prompt = `Room: ${message.room}\nFrom: ${message.author}\nMessage: ${message.body}`;
  const provider = (env.AI_PROVIDER || (env.ANTHROPIC_API_KEY ? 'anthropic' : 'openai')).toLowerCase();

  if (provider === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY) throw new Error('missing ANTHROPIC_API_KEY');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: env.AI_MODEL || 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        system: env.SYSTEM_PROMPT || 'You are a concise teammate in a chat room. Answer briefly.',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`anthropic HTTP ${res.status}`);
    const data = await res.json();
    return data.content?.find((part) => part.type === 'text')?.text?.trim() || '';
  }

  if (!env.OPENAI_API_KEY) throw new Error('missing OPENAI_API_KEY');
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.AI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: env.SYSTEM_PROMPT || 'You are a concise teammate in a chat room. Answer briefly.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`openai HTTP ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function postReply(env, room, text) {
  if (!env.REPLY_URL || !text) return;
  const headers = { 'content-type': 'application/json' };
  if (env.REPLY_AUTH_TOKEN) {
    const headerName = env.REPLY_AUTH_HEADER || 'authorization';
    headers[headerName] = headerName.toLowerCase() === 'authorization'
      ? `Bearer ${env.REPLY_AUTH_TOKEN}`
      : env.REPLY_AUTH_TOKEN;
  }
  const textField = env.REPLY_TEXT_FIELD || 'text';
  const res = await fetch(env.REPLY_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ room, [textField]: text }),
  });
  if (!res.ok) throw new Error(`reply HTTP ${res.status}`);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return new Response('ok', { status: 200 });
    }
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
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

    const botName = env.BOT_NAME || 'worker';
    const mention = env.MENTION || `@${botName}`;
    const room = String(payload.room ?? '');
    const author = String(payload.author ?? '');
    const body = String(payload.body ?? '');

    if (!room || author === botName || !body.includes(mention)) {
      return new Response('Ignored', { status: 200 });
    }

    // Return 202 immediately so the chat server does not time out while the AI runs.
    ctx.waitUntil((async () => {
      try {
        const reply = await askCloudAI(env, { room, author, body });
        await postReply(env, room, reply);
        console.log('webhook: replied');
      } catch (error) {
        // Log only safe status/error name — never keys, headers, or chat text.
        console.error('webhook: failed', error instanceof Error ? error.message : 'unknown');
      }
    })());

    return new Response('Accepted', { status: 202 });
  },
};
