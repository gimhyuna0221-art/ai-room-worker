import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { KitError, check } from '../runtime.mjs';
import {
  CONTEXT_MODES,
  DEFAULT_CONTEXT_MODE,
  formatWakeMessage,
  normalizeContextMode,
  wakeCommand,
} from './context.mjs';
import { readConversation } from './dump.mjs';

export { CONTEXT_MODES, DEFAULT_CONTEXT_MODE, formatWakeMessage, wakeCommand };

export const KOREAN_INPUT_MODES = Object.freeze(['auto', 'clipboard', 'adbkeyboard']);
export const ADB_KEYBOARD_IME = 'com.android.adbkeyboard/.AdbIME';

const runFile = promisify(execFile);
const PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const SAFE_ASCII_INPUT_RE = /^[A-Za-z0-9 _.:-]+$/;
const SHELL_ERROR_RE = /(?:^\s*(?:Error|Exception)\b|Unknown command|No shell command|Can't find service|Usage:)/im;

const isText = (value) => typeof value === 'string' && value.trim().length > 0;

function normalizeVerifyText(value) {
  if (value === undefined) return undefined;
  if (typeof value === 'string') {
    check(isText(value), 'waker.verifyText must be a non-empty string or string array.');
    return [value];
  }
  check(Array.isArray(value) && value.length > 0 && value.every(isText),
    'waker.verifyText must be a non-empty string or string array.');
  return [...value];
}

function normalizeStringList(value, fieldName) {
  if (value === undefined) return undefined;
  check(Array.isArray(value) && value.length > 0 && value.every(isText),
    `${fieldName} must be a non-empty array of strings.`);
  return [...value];
}

function normalizeKoreanInput(value = 'auto') {
  check(typeof value === 'string' && KOREAN_INPUT_MODES.includes(value),
    `waker.koreanInput must be one of: ${KOREAN_INPUT_MODES.join(', ')}.`);
  return value;
}

function normalizeTargetConfig(id, raw, defaults) {
  check(raw && typeof raw === 'object' && !Array.isArray(raw),
    `waker target "${id}" must be a JSON object.`);
  const appPackage = raw.appPackage ?? defaults.appPackage;
  const conversationText = raw.conversationText ?? defaults.conversationText;
  const verifyText = raw.verifyText !== undefined ? normalizeVerifyText(raw.verifyText) : defaults.verifyText;
  const sendLabel = raw.sendLabel ?? defaults.sendLabel;
  const sendResourceId = raw.sendResourceId !== undefined ? raw.sendResourceId : defaults.sendResourceId;
  const contextMode = normalizeContextMode(raw.contextMode ?? raw.context ?? defaults.contextMode);
  const koreanInput = normalizeKoreanInput(raw.koreanInput ?? raw.inputMethod ?? defaults.koreanInput);
  const mentions = normalizeStringList(raw.mentions, `waker.targets.${id}.mentions`);
  const rooms = normalizeStringList(raw.rooms, `waker.targets.${id}.rooms`);

  check(typeof appPackage === 'string' && PACKAGE_RE.test(appPackage) &&
    isText(conversationText) && isText(sendLabel) &&
    (sendResourceId === undefined || isText(sendResourceId)),
  'Set valid waker adbPath, deviceId, appPackage, conversationText and send selectors.');

  return {
    id,
    appPackage,
    conversationText,
    verifyText,
    sendLabel,
    sendResourceId,
    contextMode,
    koreanInput,
    mentions,
    rooms,
  };
}

function parseTargets(settings, defaults) {
  if (settings.targets === undefined) {
    const single = normalizeTargetConfig('default', settings, defaults);
    return {
      hasNamedTargets: false,
      defaultTarget: 'default',
      targets: new Map([['default', single]]),
    };
  }

  const entries = [];
  if (Array.isArray(settings.targets)) {
    for (const item of settings.targets) {
      check(item && typeof item === 'object' && !Array.isArray(item) && isText(item.id ?? item.name),
        'Each item in waker.targets array must have a non-empty id or name.');
      entries.push([String(item.id ?? item.name).trim(), item]);
    }
  } else {
    check(settings.targets && typeof settings.targets === 'object',
      'waker.targets must be a JSON object or array.');
    for (const [id, item] of Object.entries(settings.targets)) {
      check(isText(id), 'waker.targets keys must be non-empty strings.');
      entries.push([id.trim(), item]);
    }
  }
  check(entries.length > 0, 'waker.targets must define at least one target.');

  const targets = new Map();
  for (const [id, item] of entries) {
    check(!targets.has(id), `Duplicate waker target "${id}".`);
    targets.set(id, normalizeTargetConfig(id, item, defaults));
  }

  const defaultTarget = settings.defaultTarget ?? entries[0][0];
  check(typeof defaultTarget === 'string' && targets.has(defaultTarget),
    'waker.defaultTarget must match a configured target.');

  return { hasNamedTargets: true, defaultTarget, targets };
}

export function isSafeAsciiInput(text) {
  return typeof text === 'string' && text.length > 0 && SAFE_ASCII_INPUT_RE.test(text);
}

export function matchesEnteredText(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const normActual = actual.replace(/\r\n?/g, '\n');
  const normExpected = expected.replace(/\r\n?/g, '\n');
  if (normActual === normExpected) return true;
  if (normExpected.includes('\n') && normActual === normExpected.replace(/\n/g, ' ')) return true;
  return false;
}

export function formatKoreanInputGuidance(reasons = []) {
  const detail = reasons.length ? ` (${reasons.join('; ')})` : '';
  return [
    `Korean/Unicode ADB text input failed${detail}.`,
    '한국어/유니코드 ADB 입력에 실패했습니다. 아래 방법 중 하나를 설정하세요:',
    '1) ADBKeyboard 설치 및 활성화 (권장 / Recommended):',
    '   https://github.com/senzhk/ADBKeyBoard 에서 ADBKeyboard.apk 다운로드 후:',
    `   adb install ADBKeyboard.apk && adb shell ime enable ${ADB_KEYBOARD_IME} && adb shell ime set ${ADB_KEYBOARD_IME}`,
    '2) 클립보드 붙여넣기(cmd clipboard set-text + KEYCODE_PASTE)가 지원되는 Android/Redroid 이미지인지 확인하세요.',
    '3) 영문 신호만 보내려면(ASCII only) waker.contextMode를 "signal"로 설정하세요.',
  ].join('\n');
}

export function createAndroidWaker(settings, directory, run = runFile) {
  check(settings && typeof settings === 'object' && !Array.isArray(settings), 'waker must be a JSON object.');
  const {
    adbPath = 'adb',
    deviceId,
    sendLabel = 'Send',
    sendResourceId,
    cooldownSec = 180,
  } = settings;

  check(isText(adbPath) && isText(deviceId),
    'Set valid waker adbPath, deviceId, appPackage, conversationText and send selectors.');
  check(Number.isSafeInteger(cooldownSec) && cooldownSec >= 1 && cooldownSec <= 2147483,
    'waker.cooldownSec must be an integer from 1 to 2147483.');

  const defaults = {
    appPackage: settings.appPackage,
    conversationText: settings.conversationText,
    verifyText: normalizeVerifyText(settings.verifyText),
    sendLabel,
    sendResourceId,
    contextMode: normalizeContextMode(settings.contextMode ?? settings.context ?? DEFAULT_CONTEXT_MODE),
    koreanInput: normalizeKoreanInput(settings.koreanInput ?? settings.inputMethod ?? 'auto'),
  };

  const { hasNamedTargets, defaultTarget, targets } = parseTargets(settings, defaults);
  const adb = /[/\\]/.test(adbPath) ? path.resolve(directory, adbPath) : adbPath;
  const dumpPath = `/data/local/tmp/ai-room-worker-${process.pid}.xml`;

  const allMentions = [...new Set(
    [...targets.values()].flatMap((target) => target.mentions ?? []),
  )];

  function resolveTarget(targetId) {
    const id = targetId ?? defaultTarget;
    const target = targets.get(id);
    check(target, `Unknown waker target "${id}".`);
    return target;
  }

  function selectTargetsForMessages(roomId, messages, ownAuthors, fallbackMentions) {
    const candidates = messages.filter((message) => !ownAuthors.has(message.author));
    if (!candidates.length) return [];

    if (!hasNamedTargets) {
      const target = targets.get(defaultTarget);
      if (target.rooms && !target.rooms.includes(roomId)) return [];
      const activeMentions = target.mentions ?? fallbackMentions;
      const calls = candidates.filter((message) =>
        activeMentions.some((mention) => message.body.includes(mention)));
      return calls.length ? [{ target: undefined, calls }] : [];
    }

    const matched = [];
    for (const target of targets.values()) {
      if (target.rooms && !target.rooms.includes(roomId)) continue;
      const activeMentions = target.mentions ?? fallbackMentions;
      const calls = candidates.filter((message) =>
        activeMentions.some((mention) => message.body.includes(mention)));
      if (calls.length) matched.push({ target: target.id, calls });
    }
    return matched;
  }

  return {
    cooldownMs: cooldownSec * 1000,
    contextMode: defaults.contextMode,
    hasNamedTargets,
    defaultTarget,
    allMentions,
    resolveTarget,
    selectTargetsForMessages,
    async wake(entry, signal, beforeSend) {
      const target = resolveTarget(entry?.target);
      const mode = entry?.contextMode ?? target.contextMode;
      const message = formatWakeMessage(entry, mode);
      check(message, 'Unsupported room ID or cursor for Android input.');

      const selectors = {
        appPackage: target.appPackage,
        conversationText: target.conversationText,
        verifyText: target.verifyText,
        sendLabel: target.sendLabel,
        sendResourceId: target.sendResourceId,
      };

      async function shell(step, ...args) {
        signal.throwIfAborted();
        try {
          const { stdout } = await run(adb, ['-s', deviceId, 'shell', ...args], {
            signal, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
          });
          return stdout ?? '';
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          check(false, `ADB failed at ${step}.`);
        }
      }

      async function tryShell(...args) {
        signal.throwIfAborted();
        try {
          const { stdout } = await run(adb, ['-s', deviceId, 'shell', ...args], {
            signal, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
          });
          return { ok: true, stdout: stdout ?? '' };
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          return { ok: false, stdout: '' };
        }
      }

      async function screen() {
        const xml = await shell('UI dump',
          `trap 'rm -f ${dumpPath}' EXIT; uiautomator dump ${dumpPath} >/dev/null && cat ${dumpPath}`);
        return readConversation(xml, selectors);
      }

      async function tryClipboardInput(b64) {
        const setRes = await tryShell(`cmd clipboard set-text "$(printf '%s' '${b64}' | base64 -d)"`);
        if (!setRes.ok || SHELL_ERROR_RE.test(setRes.stdout)) {
          return { ok: false, dirty: false, reason: 'clipboard command unavailable' };
        }
        const pasteRes = await tryShell('input', 'keyevent', 'KEYCODE_PASTE');
        if (!pasteRes.ok) {
          return { ok: false, dirty: false, reason: 'clipboard paste keyevent failed' };
        }
        const dumped = await screen();
        if (dumped?.focused && matchesEnteredText(dumped.text, message)) {
          return { ok: true, screen: dumped };
        }
        if (dumped?.text && dumped.text.length > 0) {
          return { ok: false, dirty: true, reason: 'clipboard pasted mismatched text' };
        }
        return { ok: false, dirty: false, reason: 'clipboard paste left composer empty' };
      }

      async function tryAdbKeyboardInput(b64) {
        const listRes = await tryShell('ime', 'list', '-s');
        if (!listRes.ok || !listRes.stdout.includes(ADB_KEYBOARD_IME)) {
          return { ok: false, dirty: false, reason: 'ADBKeyboard IME not enabled' };
        }
        const setImeRes = await tryShell('ime', 'set', ADB_KEYBOARD_IME);
        if (!setImeRes.ok || SHELL_ERROR_RE.test(setImeRes.stdout)) {
          return { ok: false, dirty: false, reason: 'ADBKeyboard ime set failed' };
        }
        const broadcastRes = await tryShell('am', 'broadcast', '-a', 'ADB_INPUT_B64', '--es', 'msg', b64);
        if (!broadcastRes.ok || SHELL_ERROR_RE.test(broadcastRes.stdout)) {
          return { ok: false, dirty: false, reason: 'ADBKeyboard broadcast failed' };
        }
        const dumped = await screen();
        if (dumped?.focused && matchesEnteredText(dumped.text, message)) {
          return { ok: true, screen: dumped };
        }
        if (dumped?.text && dumped.text.length > 0) {
          return { ok: false, dirty: true, reason: 'ADBKeyboard entered mismatched text' };
        }
        return { ok: false, dirty: false, reason: 'ADBKeyboard left composer empty' };
      }

      await shell('screen wake', 'input', 'keyevent', 'KEYCODE_WAKEUP');
      const launch = await shell('app launch', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN',
        '-c', 'android.intent.category.LAUNCHER', '-p', target.appPackage);
      check(!/^\s*(?:Error|Exception)\b/im.test(launch), 'ADB app launch failed.');

      const first = await screen();
      check(first?.text === '', 'Expected conversation and empty composer were not confirmed.');
      await shell('composer focus', 'input', 'tap', ...first.input.map(String));

      const focused = await screen();
      check(focused?.focused && focused.text === '', 'Focused empty composer was not confirmed.');

      let ready;
      if (isSafeAsciiInput(message)) {
        await shell('text entry', 'input', 'text', message.replaceAll(' ', '%s'));
        ready = await screen();
      } else {
        const b64 = Buffer.from(message, 'utf8').toString('base64');
        const reasons = [];
        const strategy = target.koreanInput;

        if (strategy === 'clipboard' || strategy === 'auto') {
          const clipResult = await tryClipboardInput(b64);
          if (clipResult.ok) {
            ready = clipResult.screen;
          } else {
            reasons.push(clipResult.reason);
            if (clipResult.dirty || strategy === 'clipboard') {
              throw new KitError(formatKoreanInputGuidance(reasons));
            }
          }
        }

        if (!ready && (strategy === 'adbkeyboard' || strategy === 'auto')) {
          const imeResult = await tryAdbKeyboardInput(b64);
          if (imeResult.ok) {
            ready = imeResult.screen;
          } else {
            reasons.push(imeResult.reason);
            throw new KitError(formatKoreanInputGuidance(reasons));
          }
        }
      }

      check(ready?.focused && matchesEnteredText(ready.text, message) && ready.send,
        'Wake text or send button was not confirmed.');
      signal.throwIfAborted();
      beforeSend();
      await shell('send tap', 'input', 'tap', ...ready.send.map(String));
    },
  };
}
