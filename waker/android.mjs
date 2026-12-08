import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { check } from '../runtime.mjs';
import { readConversation } from './dump.mjs';

const runFile = promisify(execFile);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isToken = (value) => typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(value);

export function wakeCommand(room, since) {
  const cursor = Number.isSafeInteger(since) && since >= 0 ? String(since) : since;
  if (!isToken(room) || !isToken(cursor)) return undefined;
  return `check room ${room} since ${cursor}`;
}

export function createAndroidWaker(settings, directory, run = runFile) {
  check(settings && typeof settings === 'object' && !Array.isArray(settings), 'waker must be a JSON object.');
  const { adbPath = 'adb', deviceId, appPackage, conversationText, sendLabel = 'Send',
    sendResourceId, cooldownSec = 180 } = settings;
  check(isText(adbPath) && isText(deviceId) &&
    typeof appPackage === 'string' && /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(appPackage) &&
    isText(conversationText) && isText(sendLabel) && (sendResourceId === undefined || isText(sendResourceId)),
  'Set valid waker adbPath, deviceId, appPackage, conversationText and send selectors.');
  check(Number.isSafeInteger(cooldownSec) && cooldownSec >= 1 && cooldownSec <= 2147483,
    'waker.cooldownSec must be an integer from 1 to 2147483.');

  const adb = /[/\\]/.test(adbPath) ? path.resolve(directory, adbPath) : adbPath;
  const dumpPath = `/data/local/tmp/ai-room-worker-${process.pid}.xml`;
  const selectors = { appPackage, conversationText, sendLabel, sendResourceId };

  return {
    cooldownMs: cooldownSec * 1000,
    async wake({ room, since }, signal, beforeSend) {
      const command = wakeCommand(room, since);
      check(command, 'Unsupported room ID or cursor for Android input.');

      async function shell(step, ...args) {
        signal.throwIfAborted();
        try {
          const { stdout } = await run(adb, ['-s', deviceId, 'shell', ...args], {
            signal, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
          });
          return stdout;
        } catch {
          check(false, `ADB failed at ${step}.`);
        }
      }

      async function screen() {
        const xml = await shell('UI dump',
          `trap 'rm -f ${dumpPath}' EXIT; uiautomator dump ${dumpPath} >/dev/null && cat ${dumpPath}`);
        return readConversation(xml, selectors);
      }

      await shell('screen wake', 'input', 'keyevent', 'KEYCODE_WAKEUP');
      const launch = await shell('app launch', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN',
        '-c', 'android.intent.category.LAUNCHER', '-p', appPackage);
      check(!/^\s*(?:Error|Exception)\b/im.test(launch), 'ADB app launch failed.');

      const first = await screen();
      check(first?.text === '', 'Expected conversation and empty composer were not confirmed.');
      await shell('composer focus', 'input', 'tap', ...first.input.map(String));

      const focused = await screen();
      check(focused?.focused && focused.text === '', 'Focused empty composer was not confirmed.');
      await shell('text entry', 'input', 'text', command.replaceAll(' ', '%s'));

      const ready = await screen();
      check(ready?.focused && ready.text === command && ready.send, 'Wake text or send button was not confirmed.');
      signal.throwIfAborted();
      beforeSend();
      await shell('send tap', 'input', 'tap', ...ready.send.map(String));
    },
  };
}
