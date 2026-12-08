import { check } from '../runtime.mjs';
import { configuredRooms, postJson, serviceUrl } from './shared.mjs';

export function createAdapter(settings, { secret, request }) {
  const rooms = configuredRooms(settings.channels);
  const headers = { authorization: `Bearer ${secret('SLACK_BOT_TOKEN')}` };
  async function call(method, options, params) {
    const result = await request(serviceUrl('https://slack.com/api', `/${method}`, params), options, true,
      method === 'conversations.history');
    check(result.ok === true, 'Slack이 요청을 거부했습니다.');
    return result;
  }
  return {
    async listRooms() { return rooms; },
    async readSince(room, cursor) {
      const messages = [];
      let nextPage;
      let latest;
      let newest = cursor ?? '0';
      do {
        const page = await call('conversations.history', { headers }, {
          channel: room.id, oldest: cursor, latest, limit: cursor === undefined ? 1 : 15, cursor: nextPage,
        });
        for (const message of page.messages) {
          if (Number(message.ts) > Number(newest)) newest = message.ts;
          if (cursor !== undefined && Number(message.ts) > Number(cursor)) {
            messages.push({ id: message.ts, author: message.user ?? message.bot_id ?? '', body: message.text ?? '' });
          }
        }
        nextPage = page.response_metadata?.next_cursor;
        if (!nextPage && page.has_more && cursor !== undefined) {
          const boundary = page.messages.at(-1)?.ts;
          check(boundary && boundary !== latest, 'Slack이 다음 페이지 커서를 제공하지 않았습니다.');
          latest = boundary;
          nextPage = undefined;
          continue;
        }
        if (!nextPage || cursor === undefined) break;
      } while (true);
      return { messages: messages.reverse(), cursor: newest };
    },
    async send(room, text) {
      await call('chat.postMessage', postJson({ channel: room.id, text }, headers));
    },
  };
}
