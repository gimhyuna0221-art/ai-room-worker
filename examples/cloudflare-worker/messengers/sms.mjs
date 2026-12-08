// Send-only SMS adapter (Twilio Messaging API) for waking an AI reachable by SMS.
// Secrets (Workers Secrets): TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
// Vars: TWILIO_TO (+E.164), and either TWILIO_FROM (+E.164) or TWILIO_MESSAGING_SERVICE_SID (MG...)
//
// Policy note: Automated SMS requires recipient opt-in and compliance with Twilio / carrier
// messaging regulations (e.g. A2P 10DLC / sender registration where required).

import { check } from '../../../adapters/shared.mjs';

function validateE164(value, label) {
  const num = typeof value === 'string' ? value.trim() : '';
  check(/^\+\d{7,15}$/.test(num), `${label} must be an E.164 phone number starting with + (e.g. +15550001234).`);
  return num;
}

export function createAdapter(env, fetchImpl = fetch) {
  const accountSid = typeof env.TWILIO_ACCOUNT_SID === 'string' ? env.TWILIO_ACCOUNT_SID.trim() : '';
  check(/^AC[a-f0-9]{32}$/i.test(accountSid), 'Missing or invalid Worker Secret: TWILIO_ACCOUNT_SID');

  const authToken = typeof env.TWILIO_AUTH_TOKEN === 'string' ? env.TWILIO_AUTH_TOKEN.trim() : '';
  check(authToken, 'Missing Worker Secret: TWILIO_AUTH_TOKEN');

  const to = validateE164(env.TWILIO_TO, 'TWILIO_TO');
  const messagingServiceSid = typeof env.TWILIO_MESSAGING_SERVICE_SID === 'string'
    ? env.TWILIO_MESSAGING_SERVICE_SID.trim()
    : '';
  let from = '';
  if (messagingServiceSid) {
    check(/^MG[a-f0-9]{32}$/i.test(messagingServiceSid), 'TWILIO_MESSAGING_SERVICE_SID must start with MG + 32 hex chars.');
  } else {
    from = validateE164(env.TWILIO_FROM, 'TWILIO_FROM');
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const basicAuth = `Basic ${btoa(`${accountSid}:${authToken}`)}`;

  return {
    name: 'sms',
    async send(text) {
      const bodyText = String(text ?? '').trim().slice(0, 1600);
      check(bodyText.length > 0, 'SMS wake message must not be empty.');

      const form = new URLSearchParams();
      form.set('To', to);
      if (messagingServiceSid) {
        form.set('MessagingServiceSid', messagingServiceSid);
      } else {
        form.set('From', from);
      }
      form.set('Body', bodyText);

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          authorization: basicAuth,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) await res.body?.cancel?.();
      check(res.ok, `Twilio API HTTP ${res.status}`);
      await res.body?.cancel?.();
    },
  };
}
