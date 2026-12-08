// Send-only WhatsApp Business Cloud API adapter for waking an AI that lives on WhatsApp.
// Secrets (Workers Secrets): WHATSAPP_ACCESS_TOKEN
// Vars: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TO, optional WHATSAPP_API_VERSION,
//       WHATSAPP_TEMPLATE_NAME, WHATSAPP_TEMPLATE_LANG, WHATSAPP_TEMPLATE_PASS_TEXT
//
// Policy note: Automated business-initiated WhatsApp messages require recipient opt-in
// and must use an approved template message outside the 24-hour customer service window.

import { check } from '../../../adapters/shared.mjs';

function cleanPhoneNumber(value, label) {
  const digits = typeof value === 'string' ? value.trim().replace(/^\+/, '').replace(/[\s()-]+/g, '') : '';
  check(/^\d{7,15}$/.test(digits), `${label} must be a valid E.164 phone number (7-15 digits).`);
  return digits;
}

export function createAdapter(env, fetchImpl = fetch) {
  const token = typeof env.WHATSAPP_ACCESS_TOKEN === 'string' ? env.WHATSAPP_ACCESS_TOKEN.trim() : '';
  check(token, 'Missing Worker Secret: WHATSAPP_ACCESS_TOKEN');

  const phoneNumberId = typeof env.WHATSAPP_PHONE_NUMBER_ID === 'string'
    ? env.WHATSAPP_PHONE_NUMBER_ID.trim()
    : '';
  check(/^\d+$/.test(phoneNumberId), 'Set WHATSAPP_PHONE_NUMBER_ID to your Meta WhatsApp phone number ID.');

  const to = cleanPhoneNumber(env.WHATSAPP_TO, 'WHATSAPP_TO');
  const apiVersion = (env.WHATSAPP_API_VERSION || 'v21.0').trim();
  check(/^v\d+\.\d+$/.test(apiVersion), 'WHATSAPP_API_VERSION must look like v21.0.');

  const templateName = typeof env.WHATSAPP_TEMPLATE_NAME === 'string' ? env.WHATSAPP_TEMPLATE_NAME.trim() : '';
  const templateLang = (env.WHATSAPP_TEMPLATE_LANG || 'en_US').trim();
  const passTemplateText = env.WHATSAPP_TEMPLATE_PASS_TEXT === 'true';

  const endpoint = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

  return {
    name: 'whatsapp',
    async send(text) {
      const bodyText = String(text ?? '').trim().slice(0, 4096);
      check(bodyText.length > 0, 'WhatsApp wake message must not be empty.');

      let payload;
      if (templateName) {
        const template = {
          name: templateName,
          language: { code: templateLang },
        };
        if (passTemplateText) {
          template.components = [
            {
              type: 'body',
              parameters: [{ type: 'text', text: bodyText.slice(0, 1024) }],
            },
          ];
        }
        payload = {
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template,
        };
      } else {
        payload = {
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: {
            preview_url: false,
            body: bodyText,
          },
        };
      }

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) await res.body?.cancel?.();
      check(res.ok, `WhatsApp Cloud API HTTP ${res.status}`);
      await res.body?.cancel?.();
    },
  };
}
