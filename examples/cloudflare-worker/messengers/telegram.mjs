// Send-only Telegram Bot API adapter for waking an AI via a group or channel it receives.
// Secrets (Workers Secrets): TELEGRAM_WAKE_BOT_TOKEN (falls back to TELEGRAM_BOT_TOKEN if omitted)
// Vars: TELEGRAM_WAKE_CHAT_ID (group/supergroup ID like -1001234567890 or @channelusername),
//       optional TELEGRAM_WAKE_THREAD_ID (forum topic ID)
//
// Platform constraint: Telegram Bot API does not allow a bot to initiate a 1:1 DM with a
// human user account (unless that user started the bot first), and bots cannot see messages
// from other bots in groups. Use a group or channel that the target AI actively reads
// (for example, a group/channel bridged to the AI or monitored by its authorized receiver).

import { check } from '../../../adapters/shared.mjs';

export function createAdapter(env, fetchImpl = fetch) {
  const token = (env.TELEGRAM_WAKE_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN || '').trim();
  check(token, 'Missing Worker Secret: TELEGRAM_WAKE_BOT_TOKEN');

  const chatId = typeof env.TELEGRAM_WAKE_CHAT_ID === 'string' ? env.TELEGRAM_WAKE_CHAT_ID.trim() : '';
  check(
    chatId && (/^-?\d+$/.test(chatId) || /^@[A-Za-z0-9_]{5,}$/.test(chatId)),
    'Set TELEGRAM_WAKE_CHAT_ID to a numeric group/chat ID (e.g. -1001234567890) or @channelusername.',
  );

  let threadId;
  if (env.TELEGRAM_WAKE_THREAD_ID !== undefined && String(env.TELEGRAM_WAKE_THREAD_ID).trim() !== '') {
    const parsed = Number(String(env.TELEGRAM_WAKE_THREAD_ID).trim());
    check(Number.isSafeInteger(parsed) && parsed > 0, 'TELEGRAM_WAKE_THREAD_ID must be a positive integer.');
    threadId = parsed;
  }

  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(token).replace('%3A', ':')}/sendMessage`;

  return {
    name: 'telegram',
    async send(text) {
      const bodyText = String(text ?? '').trim().slice(0, 4096);
      check(bodyText.length > 0, 'Telegram wake message must not be empty.');

      const payload = {
        chat_id: chatId,
        text: bodyText,
        ...(threadId ? { message_thread_id: threadId } : {}),
      };

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) await res.body?.cancel?.();
      check(res.ok, `Telegram Bot API HTTP ${res.status}`);
      const data = await res.json();
      check(data?.ok === true, 'Telegram Bot API rejected sendMessage.');
    },
  };
}
