import { check } from '../runtime.mjs';
import { configuredRooms, postJson } from './shared.mjs';

export function createAdapter(settings, { secret, request }) {
  const rooms = configuredRooms(settings.chats);
  const base = 'https://api.telegram.org/bot' + encodeURIComponent(secret('TELEGRAM_BOT_TOKEN')).replace('%3A', ':');
  let batch;

  async function call(method, body) {
    const result = await request(`${base}/${method}`, postJson(body));
    check(result.ok === true, 'Telegram이 요청을 거부했습니다.');
    return result.result;
  }

  return {
    async listRooms() {
      batch = undefined;
      return rooms;
    },
    async readSince(room, cursor) {
      // Telegram has one update queue per bot. All rooms share the same batch and next offset.
      batch ??= await call('getUpdates', {
        offset: cursor ?? -1, limit: cursor === undefined ? 1 : 100, allowed_updates: ['message'],
      });
      let next = cursor ?? 0;
      const messages = [];
      for (const update of batch) {
        next = Math.max(next, update.update_id + 1);
        const message = update.message;
        if (cursor !== undefined && message && String(message.chat.id) === room.id) {
          messages.push({
            id: String(message.message_id), author: String(message.from?.id ?? message.sender_chat?.id ?? ''),
            body: message.text ?? message.caption ?? '',
          });
        }
      }
      return { messages, cursor: next };
    },
    async send(room, text) {
      await call('sendMessage', { chat_id: room.id, text });
    },
  };
}
