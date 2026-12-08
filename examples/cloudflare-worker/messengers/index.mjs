// Send-only messenger adapters for waking an AI that lives inside a messenger or inbox
// directly from Cloudflare Workers (no phone, no PC required).

import { check } from '../../../adapters/shared.mjs';
import { createAdapter as createWhatsApp } from './whatsapp.mjs';
import { createAdapter as createTelegram } from './telegram.mjs';
import { createAdapter as createEmail } from './email.mjs';
import { createAdapter as createSms } from './sms.mjs';

const MESSENGER_FACTORIES = {
  whatsapp: createWhatsApp,
  telegram: createTelegram,
  email: createEmail,
  sms: createSms,
};

export { createWhatsApp, createTelegram, createEmail, createSms };

export function resolveMessengerChannel(env) {
  const explicit = (env.MESSENGER_CHANNEL || '').trim().toLowerCase();
  if (explicit) {
    check(
      Object.hasOwn(MESSENGER_FACTORIES, explicit),
      'MESSENGER_CHANNEL must be whatsapp, telegram, email, or sms.',
    );
    return explicit;
  }
  if (env.WHATSAPP_ACCESS_TOKEN) return 'whatsapp';
  if (env.TELEGRAM_WAKE_CHAT_ID) return 'telegram';
  if (env.RESEND_API_KEY || env.SENDGRID_API_KEY) return 'email';
  if (env.TWILIO_ACCOUNT_SID) return 'sms';
  check(false, 'Set MESSENGER_CHANNEL (whatsapp, telegram, email, or sms).');
}

export function createMessengerAdapter(env, fetchImpl = fetch) {
  const channel = resolveMessengerChannel(env);
  return {
    channel,
    adapter: MESSENGER_FACTORIES[channel](env, fetchImpl),
  };
}

export function formatMessengerWake(room, messages, cursor, env = {}) {
  const roomId = String(room?.id ?? '').trim();
  const roomName = String(room?.name || roomId);
  const latest = messages.at(-1) || { author: '', body: '' };
  const hasCursor = cursor !== undefined && cursor !== null && String(cursor).trim() !== '';
  const wakeLine = hasCursor ? `check room ${roomId} since ${cursor}` : `check room ${roomId}`;

  if ((env.MESSENGER_WAKE_FORMAT || '').trim().toLowerCase() === 'command') {
    return {
      subject: `${roomName} (${roomId})`,
      text: wakeLine,
    };
  }

  const summary = messages
    .map((msg) => `[${roomName} / ${roomId}] ${msg.author}: ${String(msg.body ?? '').slice(0, 500)}`)
    .join('\n---\n');

  return {
    subject: `${roomName} (${latest.author || roomId})`,
    text: `${wakeLine}\n${summary}`,
  };
}
