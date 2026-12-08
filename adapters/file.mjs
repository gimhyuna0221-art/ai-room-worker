import fs from 'node:fs/promises';
import path from 'node:path';
import { check } from '../runtime.mjs';
import { configuredRooms } from './shared.mjs';

export function createAdapter(settings, { directory }) {
  const root = path.resolve(directory, settings.directory ?? 'local-chat');
  const inbox = path.join(root, 'inbox');
  const outbox = path.join(root, 'outbox');
  const rooms = configuredRooms(settings.rooms);
  function roomFile(folder, id) {
    check(/^[\p{L}\p{N}_-]+$/u.test(id) && !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(id),
      'file 어댑터의 방 ID에는 문자, 숫자, 밑줄, 하이픈을 사용하세요. 운영체제 예약 이름은 사용할 수 없습니다.');
    return path.join(folder, `${id}.jsonl`);
  }
  return {
    async listRooms() {
      await fs.mkdir(inbox, { recursive: true });
      return rooms;
    },
    async readSince(room, cursor) {
      let input;
      try { input = await fs.readFile(roomFile(inbox, room.id)); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        input = Buffer.alloc(0);
      }
      const end = input.lastIndexOf(10) + 1;
      const start = cursor ?? end;
      check(Number.isSafeInteger(start) && start >= 0 && start <= end && (!start || input[start - 1] === 10),
        'file inbox는 줄 끝에 줄바꿈을 붙여 추가하세요. 기존 파일이 짧아졌거나 커서가 올바르지 않습니다.');
      const messages = input.subarray(start, end).toString('utf8').split(/\r?\n/).filter((line) => line.trim()).map((line) => {
        const { id, author, body } = JSON.parse(line.replace(/^\uFEFF/, ''));
        check(['string', 'number'].includes(typeof id) && typeof author === 'string' && typeof body === 'string',
          'file inbox의 각 줄에 id, author, body를 지정하세요.');
        return { id: String(id), author, body };
      });
      return { messages, cursor: end };
    },
    async send(room, text) {
      const output = roomFile(outbox, room.id);
      await fs.mkdir(outbox, { recursive: true });
      await fs.appendFile(output, JSON.stringify({ room: room.id, text }) + '\n', 'utf8');
    },
  };
}
