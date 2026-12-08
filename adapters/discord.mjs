import { configuredRooms, postJson, serviceUrl } from './shared.mjs';

export function createAdapter(settings, { secret, request }) {
  const rooms = configuredRooms(settings.channels);
  const headers = { authorization: `Bot ${secret('DISCORD_BOT_TOKEN')}` };
  const url = (room, params) => serviceUrl('https://discord.com/api/v10',
    `/channels/${encodeURIComponent(room.id)}/messages`, params);
  return {
    async listRooms() { return rooms; },
    async readSince(room, cursor) {
      const messages = [];
      const limit = cursor === undefined ? 1 : 100;
      let before;
      let newest = cursor ?? '0';
      for (;;) {
        const page = await request(url(room, { limit, before }), { headers });
        if (!page.length) break;
        for (const message of page) {
          if (BigInt(message.id) > BigInt(newest)) newest = message.id;
          if (cursor !== undefined && BigInt(message.id) > BigInt(cursor)) {
            messages.push({ id: message.id, author: message.author.id, body: message.content ?? '' });
          }
        }
        before = page.at(-1).id;
        if (page.length < limit || cursor === undefined || BigInt(before) <= BigInt(cursor)) break;
      }
      return { messages: messages.reverse(), cursor: newest };
    },
    send(room, text) {
      return request(url(room), postJson({ content: text, allowed_mentions: { parse: [] } }, headers), false);
    },
  };
}
