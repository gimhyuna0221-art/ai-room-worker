import assert from 'node:assert/strict';
import test from 'node:test';
import {
  callDirectAI,
  handleFetch,
  pollRooms,
  signPayload,
  verifySignature,
  wakeMessengerAI,
} from './worker.mjs';
import {
  createEmail,
  createSms,
  createTelegram,
  createWhatsApp,
} from './messengers/index.mjs';

function createMemoryKV() {
  const store = new Map();
  let puts = 0;
  return {
    get puts() { return puts; },
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async put(key, value) { puts += 1; store.set(key, String(value)); },
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('Cron pollRooms reuses secretary-room adapter, skips idle KV writes, and replies via Gemini API', async () => {
  const kv = createMemoryKV();
  const requests = [];
  let stage = 0;

  const mockFetch = async (url, options = {}) => {
    const u = String(url);
    requests.push({ url: u, method: options.method || 'GET', headers: options.headers, body: options.body });

    if (u.endsWith('/api/ext/session-alive')) return new Response(null, { status: 204 });
    if (u.endsWith('/api/ext/rooms')) {
      return jsonResponse({ rooms: [{ slug: 'demo', name: 'Demo Room', cursor: 10 }] });
    }
    if (u.includes('/api/ext/msgs')) {
      if (stage === 1) return jsonResponse({ messages: [], cursor: 10 });
      return jsonResponse({
        messages: [
          { id: '11', author: { name: 'worker' }, body: '@worker self message ignored' },
          { id: '12', author: { name: 'alice' }, body: '@worker hello from cloud' },
        ],
        cursor: 12,
      });
    }
    if (u.endsWith('/api/ext/status')) return new Response(null, { status: 204 });
    if (u.endsWith('/api/ext/send')) return new Response(null, { status: 204 });
    if (u.includes('generativelanguage.googleapis.com')) {
      assert.equal(options.headers['x-goog-api-key'], 'fake-gemini-key');
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: 'Hello from Gemini!' }] } }],
      });
    }
    throw new Error(`Unexpected URL: ${u}`);
  };

  const env = {
    CURSORS: kv,
    ADAPTER: 'secretary-room',
    SECRETARY_ROOM_BASE: 'https://rooms.example.com',
    SECRETARY_ROOM_KEY: 'fake-room-key',
    BOT_NAME: 'worker',
    MENTION: '@worker',
    ROOMS: 'demo',
    WAKE_MODE: 'api',
    GEMINI_API_KEY: 'fake-gemini-key',
  };

  // First tick: establishes baseline cursor -> 1 KV write, 0 wakes.
  stage = 0;
  const r0 = await pollRooms(env, mockFetch);
  assert.equal(r0.kvWritten, true);
  assert.equal(r0.woken, 0);
  assert.equal(kv.puts, 1);

  // Second tick (idle): cursor unchanged -> 0 KV writes, 0 wakes.
  stage = 1;
  const r1 = await pollRooms(env, mockFetch);
  assert.equal(r1.kvWritten, false);
  assert.equal(r1.woken, 0);
  assert.equal(kv.puts, 1);

  // Third tick: mention arrives -> cursor advances, Gemini called, reply posted via adapter.
  stage = 2;
  const r2 = await pollRooms(env, mockFetch);
  assert.equal(r2.kvWritten, true);
  assert.equal(r2.woken, 1);
  assert.equal(kv.puts, 2);

  const sendReq = requests.find((req) => req.url.endsWith('/api/ext/send'));
  assert.ok(sendReq, 'Expected adapter.send() to post reply');
  assert.deepEqual(JSON.parse(sendReq.body), { room: 'demo', body: 'Hello from Gemini!' });
});

test('Webhook POST /webhook verifies HMAC-SHA256 and dispatches GitHub repository_dispatch', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method, headers: options.headers, body: options.body });
    return new Response(null, { status: 204 });
  };

  const env = {
    WEBHOOK_SECRET: 'top-secret-webhook',
    BOT_NAME: 'worker',
    MENTION: '@worker',
    WAKE_MODE: 'github',
    GITHUB_REPO: 'octocat/demo-repo',
    GITHUB_TOKEN: 'ghp_fake_token',
    GITHUB_EVENT_TYPE: 'ai-room-mention',
  };

  // Invalid signature rejected before JSON parsing.
  const badRes = await handleFetch(
    new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'x-webhook-signature': 'sha256=deadbeef' },
      body: '{invalid-json',
    }),
    env,
    null,
    mockFetch,
  );
  assert.equal(badRes.status, 401);
  assert.equal(calls.length, 0);

  // Health check works without secrets.
  const healthRes = await handleFetch(new Request('https://worker.example.com/health'), env, null, mockFetch);
  assert.equal(healthRes.status, 200);
  assert.equal(await healthRes.text(), 'ok');

  // Valid signed mention dispatches GitHub repository_dispatch.
  const rawBody = JSON.stringify({ room: 'eng', author: 'bob', body: '@worker fix the bug', id: '99' });
  const sig = await signPayload(rawBody, env.WEBHOOK_SECRET);
  assert.equal(await verifySignature(rawBody, sig, env.WEBHOOK_SECRET), true);

  const okRes = await handleFetch(
    new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'x-webhook-signature': sig, 'content-type': 'application/json' },
      body: rawBody,
    }),
    env,
    null,
    mockFetch,
  );
  assert.equal(okRes.status, 202);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/octocat/demo-repo/dispatches');
  assert.equal(calls[0].headers.authorization, 'Bearer ghp_fake_token');
  const dispatched = JSON.parse(calls[0].body);
  assert.equal(dispatched.event_type, 'ai-room-mention');
  assert.equal(dispatched.client_payload.room, 'eng');
  assert.equal(dispatched.client_payload.author, 'bob');
});

test('Webhook wake mode forwards signed payload to external service and optionally posts reply', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method, headers: options.headers, body: options.body });
    if (String(url) === 'https://agent.example.com/hook') {
      return jsonResponse({ reply: 'External agent says hi!' });
    }
    if (String(url) === 'https://chat.example.com/messages') {
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const env = {
    WEBHOOK_SECRET: 'incoming-secret',
    ADAPTER: 'http',
    ROOMS: 'demo',
    HTTP_READ_URL: 'https://chat.example.com/messages?room={room}&since={cursor}',
    HTTP_SEND_URL: 'https://chat.example.com/messages',
    WAKE_MODE: 'webhook',
    TARGET_WEBHOOK_URL: 'https://agent.example.com/hook',
    TARGET_WEBHOOK_SECRET: 'outgoing-secret',
    TARGET_WEBHOOK_POST_REPLY: 'true',
  };

  const rawBody = JSON.stringify({ room: 'demo', author: 'carol', body: '@worker ping' });
  const sig = await signPayload(rawBody, env.WEBHOOK_SECRET);

  const res = await handleFetch(
    new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'x-webhook-signature': sig },
      body: rawBody,
    }),
    env,
    null,
    mockFetch,
  );
  assert.equal(res.status, 202);
  assert.equal(calls.length, 2);

  const [forwardCall, replyCall] = calls;
  assert.equal(forwardCall.url, 'https://agent.example.com/hook');
  assert.equal(
    await verifySignature(forwardCall.body, forwardCall.headers['x-webhook-signature'], env.TARGET_WEBHOOK_SECRET),
    true,
  );
  assert.equal(replyCall.url, 'https://chat.example.com/messages');
  assert.deepEqual(JSON.parse(replyCall.body), { room: 'demo', text: 'External agent says hi!' });
});

test('Cron pollRooms skips gracefully when CURSORS KV is not bound', async () => {
  const res = await pollRooms({ ADAPTER: 'secretary-room' }, async () => {
    throw new Error('Should not call fetch without CURSORS KV');
  });
  assert.equal(res.skipped, 'missing-kv');
  assert.equal(res.woken, 0);
});

test('callDirectAI supports Anthropic and OpenAI keys without external network calls', async () => {
  const room = { id: 'demo', name: 'Demo' };
  const messages = [{ id: '1', author: 'alice', body: '@worker hi' }];

  const anthropicReply = await callDirectAI(
    { ANTHROPIC_API_KEY: 'sk-ant-fake' },
    room,
    messages,
    async (url, options) => {
      assert.equal(String(url), 'https://api.anthropic.com/v1/messages');
      assert.equal(options.headers['x-api-key'], 'sk-ant-fake');
      return jsonResponse({ content: [{ type: 'text', text: 'Hi from Claude' }] });
    },
  );
  assert.equal(anthropicReply, 'Hi from Claude');

  const openaiReply = await callDirectAI(
    { OPENAI_API_KEY: 'sk-openai-fake' },
    room,
    messages,
    async (url, options) => {
      assert.equal(String(url), 'https://api.openai.com/v1/chat/completions');
      assert.equal(options.headers.authorization, 'Bearer sk-openai-fake');
      return jsonResponse({ choices: [{ message: { content: 'Hi from OpenAI' } }] });
    },
  );
  assert.equal(openaiReply, 'Hi from OpenAI');
});

test('Messenger adapter: WhatsApp Business Cloud API sends text and approved template messages', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method, headers: options.headers, body: JSON.parse(options.body) });
    return jsonResponse({ messages: [{ id: 'wamid.test' }] });
  };

  const textAdapter = createWhatsApp(
    {
      WHATSAPP_ACCESS_TOKEN: 'wa-secret-token',
      WHATSAPP_PHONE_NUMBER_ID: '1234567890',
      WHATSAPP_TO: '+1 (555) 000-1234',
    },
    mockFetch,
  );
  assert.equal(typeof textAdapter.send, 'function');
  assert.equal(textAdapter.readSince, undefined);
  await textAdapter.send('check room demo since 42');

  const templateAdapter = createWhatsApp(
    {
      WHATSAPP_ACCESS_TOKEN: 'wa-secret-token',
      WHATSAPP_PHONE_NUMBER_ID: '1234567890',
      WHATSAPP_TO: '15550001234',
      WHATSAPP_API_VERSION: 'v21.0',
      WHATSAPP_TEMPLATE_NAME: 'ai_room_wake',
      WHATSAPP_TEMPLATE_LANG: 'ko',
      WHATSAPP_TEMPLATE_PASS_TEXT: 'true',
    },
    mockFetch,
  );
  await templateAdapter.send('check room demo since 42');

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/1234567890/messages');
  assert.equal(calls[0].headers.authorization, 'Bearer wa-secret-token');
  assert.deepEqual(calls[0].body, {
    messaging_product: 'whatsapp',
    to: '15550001234',
    type: 'text',
    text: { preview_url: false, body: 'check room demo since 42' },
  });
  assert.equal(calls[1].body.type, 'template');
  assert.equal(calls[1].body.template.name, 'ai_room_wake');
  assert.equal(calls[1].body.template.language.code, 'ko');
  assert.equal(calls[1].body.template.components[0].parameters[0].text, 'check room demo since 42');
});

test('Messenger adapter: Telegram sends wake message to AI group/channel with optional thread ID', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method, body: JSON.parse(options.body) });
    return jsonResponse({ ok: true, result: { message_id: 7 } });
  };

  const adapter = createTelegram(
    {
      TELEGRAM_WAKE_BOT_TOKEN: '123456:ABC-DEF-fake',
      TELEGRAM_WAKE_CHAT_ID: '-1001234567890',
      TELEGRAM_WAKE_THREAD_ID: '42',
    },
    mockFetch,
  );
  assert.equal(adapter.readSince, undefined);
  await adapter.send('check room demo since 10');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.telegram.org/bot123456:ABC-DEF-fake/sendMessage');
  assert.deepEqual(calls[0].body, {
    chat_id: '-1001234567890',
    text: 'check room demo since 10',
    message_thread_id: 42,
  });
});

test('Messenger adapter: Email supports Resend and SendGrid send-only APIs', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers, body: JSON.parse(options.body) });
    return new Response(null, { status: 202 });
  };

  const resend = createEmail(
    {
      RESEND_API_KEY: 're_fake_key',
      EMAIL_FROM: 'worker@mail.example.com',
      EMAIL_TO: 'ai@example.com',
    },
    mockFetch,
  );
  await resend.send('check room demo since 5', { subject: 'demo (alice)' });

  const sendgrid = createEmail(
    {
      SENDGRID_API_KEY: 'SG.fake_key',
      EMAIL_FROM: 'worker@mail.example.com',
      EMAIL_TO: 'ai1@example.com, ai2@example.com',
      EMAIL_SUBJECT_PREFIX: '[Wake]',
    },
    mockFetch,
  );
  await sendgrid.send('check room demo since 6', { subject: 'demo (bob)' });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].headers.authorization, 'Bearer re_fake_key');
  assert.deepEqual(calls[0].body, {
    from: 'worker@mail.example.com',
    to: ['ai@example.com'],
    subject: '[ai-room-worker] demo (alice)',
    text: 'check room demo since 5',
  });

  assert.equal(calls[1].url, 'https://api.sendgrid.com/v3/mail/send');
  assert.equal(calls[1].headers.authorization, 'Bearer SG.fake_key');
  assert.deepEqual(calls[1].body.personalizations[0].to, [
    { email: 'ai1@example.com' },
    { email: 'ai2@example.com' },
  ]);
  assert.equal(calls[1].body.subject, '[Wake] demo (bob)');
});

test('Messenger adapter: Twilio SMS sends form-urlencoded message with Basic Auth', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers, body: options.body });
    return jsonResponse({ sid: 'SM00000000000000000000000000000000' }, 201);
  };

  const sid = 'AC_TEST_SID_PLACEHOLDER';
  const sms = createSms(
    {
      TWILIO_ACCOUNT_SID: sid,
      TWILIO_AUTH_TOKEN: 'twilio-secret-token',
      TWILIO_FROM: '+15550001111',
      TWILIO_TO: '+15550002222',
    },
    mockFetch,
  );
  assert.equal(sms.readSince, undefined);
  await sms.send('check room demo since 9');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`);
  assert.equal(calls[0].headers.authorization, `Basic ${btoa(`${sid}:twilio-secret-token`)}`);
  const params = new URLSearchParams(calls[0].body);
  assert.equal(params.get('From'), '+15550001111');
  assert.equal(params.get('To'), '+15550002222');
  assert.equal(params.get('Body'), 'check room demo since 9');
});

test('WAKE_MODE=messenger works via POST /webhook and wakeMessengerAI without chat secrets', async () => {
  const calls = [];
  const mockFetch = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers, body: options.body });
    return jsonResponse({ ok: true, result: { message_id: 99 } });
  };

  const env = {
    WEBHOOK_SECRET: 'hook-secret',
    BOT_NAME: 'worker',
    MENTION: '@worker',
    WAKE_MODE: 'messenger',
    MESSENGER_CHANNEL: 'telegram',
    MESSENGER_WAKE_FORMAT: 'command',
    TELEGRAM_WAKE_BOT_TOKEN: '999999:wake-token',
    TELEGRAM_WAKE_CHAT_ID: '@my_ai_channel',
  };

  const rawBody = JSON.stringify({ room: 'demo', author: 'dana', body: '@worker run checks', cursor: '77' });
  const sig = await signPayload(rawBody, env.WEBHOOK_SECRET);
  const res = await handleFetch(
    new Request('https://worker.example.com/webhook', {
      method: 'POST',
      headers: { 'x-webhook-signature': sig },
      body: rawBody,
    }),
    env,
    null,
    mockFetch,
  );
  assert.equal(res.status, 202);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].body), {
    chat_id: '@my_ai_channel',
    text: 'check room demo since 77',
  });

  await assert.rejects(
    () => wakeMessengerAI({ MESSENGER_CHANNEL: 'whatsapp' }, { id: 'demo' }, [{ author: 'a', body: 'hi' }], '1', mockFetch),
    /WHATSAPP_ACCESS_TOKEN/,
  );
});
