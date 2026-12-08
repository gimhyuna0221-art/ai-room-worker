import { check } from '../runtime.mjs';

export const CONTEXT_MODES = Object.freeze(['signal', 'compact', 'full']);
export const DEFAULT_CONTEXT_MODE = 'compact';

const isToken = (value) => typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(value);

export function normalizeCursor(since) {
  const cursor = Number.isSafeInteger(since) && since >= 0 ? String(since) : since;
  return isToken(cursor) ? cursor : undefined;
}

export function wakeCommand(room, since) {
  const cursor = normalizeCursor(since);
  if (!isToken(room) || !cursor) return undefined;
  return `check room ${room} since ${cursor}`;
}

export function normalizeContextMode(mode = DEFAULT_CONTEXT_MODE) {
  check(typeof mode === 'string' && CONTEXT_MODES.includes(mode),
    `waker.contextMode must be one of: ${CONTEXT_MODES.join(', ')}.`);
  return mode;
}

function collapseWhitespace(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function truncateText(text, maxChars) {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return text.slice(0, maxChars);
  return text.slice(0, maxChars - 1).trimEnd() + '…';
}

function formatAuthor(author) {
  const clean = collapseWhitespace(author);
  return clean || 'unknown';
}

function formatMessageLine(message, maxBodyChars) {
  const author = formatAuthor(message?.author);
  const rawBody = String(message?.body ?? '').replace(/\r\n?/g, '\n').trim();
  const body = maxBodyChars ? truncateText(rawBody, maxBodyChars) : rawBody;
  return `${author}: ${body}`;
}

export function summarizePrecedingMessages(messages, { maxMessages = 3, maxSnippetChars = 60 } = {}) {
  if (!Array.isArray(messages) || messages.length === 0) return '';
  const recent = messages
    .filter((message) => message && typeof message.body === 'string' && message.body.trim().length > 0)
    .slice(-maxMessages);
  if (!recent.length) return '';
  return recent
    .map((message) => `${formatAuthor(message.author)}: ${truncateText(collapseWhitespace(message.body), maxSnippetChars)}`)
    .join(' / ');
}

function normalizeMessageList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item && typeof item === 'object' && typeof item.body === 'string');
}

export function formatWakeMessage(entry, mode = DEFAULT_CONTEXT_MODE, options = {}) {
  const resolvedMode = normalizeContextMode(mode);
  const { room, since, roomName, call, calls, before, messages } = entry ?? {};
  const signal = wakeCommand(room, since);
  if (!signal) return undefined;

  if (resolvedMode === 'signal') return signal;

  const cursor = normalizeCursor(since);
  const maxBefore = options.maxBefore ?? 3;
  const maxSnippetChars = options.maxSnippetChars ?? 60;
  const maxCallChars = options.maxCallChars ?? 3000;
  const maxFullChars = options.maxFullChars ?? 4000;

  const callList = normalizeMessageList(calls);
  if (!callList.length && call && typeof call === 'object' && typeof call.body === 'string') {
    callList.push(call);
  }
  const beforeList = normalizeMessageList(before);
  const allMessages = normalizeMessageList(messages);

  const label = roomName && collapseWhitespace(roomName) !== room
    ? `${collapseWhitespace(roomName)} (${room})`
    : room;

  if (resolvedMode === 'compact') {
    const effectiveCalls = callList.length ? callList : (allMessages.length ? [allMessages.at(-1)] : []);
    if (!effectiveCalls.length) return signal;

    const preceding = beforeList.length
      ? beforeList
      : (allMessages.length > 1 ? allMessages.slice(0, -1) : []);
    const summary = summarizePrecedingMessages(preceding, {
      maxMessages: maxBefore,
      maxSnippetChars,
    });

    const lines = [];
    if (summary) {
      lines.push(`[방 ${label}] 앞 요약: ${summary}`);
    } else {
      lines.push(`[방 ${label}]`);
    }
    const callText = effectiveCalls.map((item) => formatMessageLine(item)).join('\n');
    lines.push(truncateText(callText, maxCallChars));
    lines.push(`더 필요하면 since ${cursor} 읽기`);
    return lines.join('\n');
  }

  // resolvedMode === 'full'
  const fullList = allMessages.length
    ? allMessages
    : [...beforeList, ...callList];
  if (!fullList.length) return signal;

  const header = `[방 ${label} / since ${cursor}]`;
  const body = fullList.map((item) => formatMessageLine(item)).join('\n');
  const full = `${header}\n${body}`;
  return truncateText(full, maxFullChars);
}
