// Send-only Email adapter (Resend or SendGrid) for waking an AI that accepts tasks by email.
// Secrets (Workers Secrets): RESEND_API_KEY or SENDGRID_API_KEY
// Vars: EMAIL_FROM, EMAIL_TO (comma-separated allowed), optional EMAIL_PROVIDER (resend | sendgrid),
//       optional EMAIL_SUBJECT_PREFIX
//
// Policy note: Send only to opted-in AI inboxes using a verified sender domain (SPF/DKIM).

import { check } from '../../../adapters/shared.mjs';

function validateEmail(value, label) {
  const email = typeof value === 'string' ? value.trim() : '';
  check(
    email.length > 3 && email.length <= 254 && !/[\r\n]/.test(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
    `${label} must be a valid email address.`,
  );
  return email;
}

function parseRecipients(value) {
  const raw = typeof value === 'string' ? value.split(',').map((item) => item.trim()).filter(Boolean) : [];
  check(raw.length > 0, 'Set EMAIL_TO to the AI inbox email address.');
  return raw.map((addr) => validateEmail(addr, 'EMAIL_TO'));
}

export function createAdapter(env, fetchImpl = fetch) {
  const explicit = (env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const provider = explicit
    || (env.RESEND_API_KEY ? 'resend' : env.SENDGRID_API_KEY ? 'sendgrid' : '');
  check(
    ['resend', 'sendgrid'].includes(provider),
    'Set EMAIL_PROVIDER (resend or sendgrid) and RESEND_API_KEY or SENDGRID_API_KEY in Workers Secrets.',
  );

  const from = validateEmail(env.EMAIL_FROM, 'EMAIL_FROM');
  const to = parseRecipients(env.EMAIL_TO);
  const subjectPrefix = (env.EMAIL_SUBJECT_PREFIX || '[ai-room-worker]').replace(/[\r\n]+/g, ' ').trim();

  if (provider === 'resend') {
    const apiKey = typeof env.RESEND_API_KEY === 'string' ? env.RESEND_API_KEY.trim() : '';
    check(apiKey, 'Missing Worker Secret: RESEND_API_KEY');

    return {
      name: 'email',
      provider: 'resend',
      async send(text, options = {}) {
        const bodyText = String(text ?? '').trim().slice(0, 16_000);
        check(bodyText.length > 0, 'Email wake message must not be empty.');
        const rawSubject = options.subject ? `${subjectPrefix} ${options.subject}` : `${subjectPrefix} Wake`;
        const subject = rawSubject.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);

        const res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ from, to, subject, text: bodyText }),
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) await res.body?.cancel?.();
        check(res.ok, `Resend API HTTP ${res.status}`);
        await res.body?.cancel?.();
      },
    };
  }

  const apiKey = typeof env.SENDGRID_API_KEY === 'string' ? env.SENDGRID_API_KEY.trim() : '';
  check(apiKey, 'Missing Worker Secret: SENDGRID_API_KEY');

  return {
    name: 'email',
    provider: 'sendgrid',
    async send(text, options = {}) {
      const bodyText = String(text ?? '').trim().slice(0, 16_000);
      check(bodyText.length > 0, 'Email wake message must not be empty.');
      const rawSubject = options.subject ? `${subjectPrefix} ${options.subject}` : `${subjectPrefix} Wake`;
      const subject = rawSubject.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);

      const res = await fetchImpl('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: to.map((email) => ({ email })) }],
          from: { email: from },
          subject,
          content: [{ type: 'text/plain', value: bodyText }],
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) await res.body?.cancel?.();
      check(res.ok, `SendGrid API HTTP ${res.status}`);
      await res.body?.cancel?.();
    },
  };
}
