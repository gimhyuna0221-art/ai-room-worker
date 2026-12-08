import { check } from '../runtime.mjs';
import { configuredRooms, postJson } from './shared.mjs';

function valueAt(value, field) {
  if (field === '') return value;
  for (const key of field.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

function fillUrl(url, room, cursor) {
  const cursorText = cursor === undefined ? '' : typeof cursor === 'object' ? JSON.stringify(cursor) : String(cursor);
  return url.replaceAll('{room}', encodeURIComponent(room.id)).replaceAll('{cursor}', encodeURIComponent(cursorText));
}

function putAt(object, field, value) {
  const keys = field.split('.');
  const last = keys.pop();
  for (const key of keys) {
    object[key] ??= Object.create(null);
    check(typeof object[key] === 'object', 'HTTP 전송 JSON 경로가 겹칩니다.');
    object = object[key];
  }
  check(!Object.hasOwn(object, last), 'HTTP 전송 JSON 경로가 겹칩니다.');
  object[last] = value;
}

export function createAdapter(settings, { secret, request }) {
  const rooms = configuredRooms(settings.rooms);
  check(typeof settings.readUrl === 'string' && typeof settings.sendUrl === 'string',
    'http.readUrl과 http.sendUrl을 지정하세요.');
  const paths = { messages: 'messages', cursor: 'cursor', id: 'id', author: 'author', body: 'body', ...settings.paths };
  check(Object.values(paths).every((field) => typeof field === 'string'), 'http.paths에는 점으로 구분한 JSON 경로 문자열을 지정하세요.');
  const sendPaths = { room: 'room', text: 'text', ...settings.sendPaths };
  check((sendPaths.room === null || (typeof sendPaths.room === 'string' && sendPaths.room.split('.').every(Boolean))) &&
    typeof sendPaths.text === 'string' && sendPaths.text.split('.').every(Boolean), 'http.sendPaths의 전송 JSON 경로를 확인하세요.');
  const auth = settings.auth;
  const headers = {};
  if (auth !== undefined) {
    check(auth && typeof auth.header === 'string' && /^[A-Za-z0-9-]+$/.test(auth.header),
      'http.auth.header에 인증 헤더 이름을 지정하세요.');
    const prefix = auth.scheme === 'Bearer' ? 'Bearer ' : '';
    check(auth.scheme === undefined || auth.scheme === 'Bearer', 'http.auth.scheme에는 Bearer를 지정하거나 생략하세요.');
    Object.defineProperty(headers, auth.header, { value: prefix + secret('WORKER_HTTP_TOKEN'), enumerable: true });
  }
  return {
    async listRooms() { return rooms; },
    async readSince(room, cursor) {
      const response = await request(fillUrl(settings.readUrl, room, cursor), { headers });
      const rows = valueAt(response, paths.messages);
      const next = valueAt(response, paths.cursor);
      check(Array.isArray(rows) && next !== undefined, 'HTTP 응답에서 메시지 배열과 다음 커서 경로를 확인하세요.');
      const messages = rows.map((row) => {
        const id = valueAt(row, paths.id);
        const author = valueAt(row, paths.author);
        const body = valueAt(row, paths.body);
        check(['string', 'number'].includes(typeof id) && ['string', 'number'].includes(typeof author) && typeof body === 'string',
          'HTTP 메시지의 ID, 작성자, 본문 경로를 확인하세요.');
        return { id: String(id), author: String(author), body };
      });
      return { messages, cursor: next };
    },
    send(room, text) {
      const body = Object.create(null);
      if (sendPaths.room !== null) putAt(body, sendPaths.room, room.id);
      putAt(body, sendPaths.text, text);
      return request(fillUrl(settings.sendUrl, room), postJson(body, headers), false);
    },
  };
}
