import { check } from '../runtime.mjs';
import { postJson, serviceUrl } from './shared.mjs';

export function createAdapter(settings, { secret, request }) {
  check(typeof settings.base === 'string' && settings.base.length, 'secretary-room.base에 서버 URL을 지정하세요.');
  const headers = { 'x-key': secret('SECRETARY_ROOM_KEY') };
  const call = (endpoint, options, params, parseJson) =>
    request(serviceUrl(settings.base, endpoint, params), options, parseJson);

  return {
    async listRooms() {
      await call('/api/ext/session-alive', postJson({}, headers), {}, false).catch(() => {});
      const { rooms } = await call('/api/ext/rooms', { headers });
      return (rooms ?? []).map((room) => ({ id: room.slug, name: room.name, initialCursor: Number(room.cursor ?? 0) }));
    },
    async readSince(room, cursor) {
      if (cursor === undefined) return { messages: [], cursor: room.initialCursor ?? 0 };
      const page = await call('/api/ext/msgs', { headers }, { room: room.id, since: cursor ?? 0 });
      return {
        messages: (page.messages ?? []).map((message) => ({
          id: String(message.id), author: message.author?.name ?? '', body: String(message.body ?? ''),
        })),
        cursor: page.cursor ?? (page.messages?.length ? undefined : cursor),
      };
    },
    send(room, text) {
      return call('/api/ext/send', postJson({ room: room.id, body: text }, headers), {}, false);
    },
    setStatus(room, state) {
      return call('/api/ext/status', postJson({ room: room.id, state }, headers), {}, false);
    },
  };
}
