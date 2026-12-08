import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAndroidWaker, wakeCommand } from './android.mjs';
import { readConversation } from './dump.mjs';

const settings = {
  adbPath: 'adb-example', deviceId: 'EXAMPLE-DEVICE', appPackage: 'com.example.assistant',
  conversationText: 'Room & Assistant', sendLabel: 'Send', cooldownSec: 12,
};
const xml = readFileSync(new URL('./fixtures/conversation.xml', import.meta.url), 'utf8');
const command = 'check room demo since 42';
const typed = xml.replace('text="Message"', 'text="check&#32;room&#32;demo&#32;since&#32;&#x34;2"');
const unfocused = xml.replace('focused="true"', 'focused="false"');

test('finds the conversation header, empty composer and labeled send control', () => {
  assert.deepEqual(readConversation(xml, settings), {
    input: [460, 1250], focused: true, text: '', send: [950, 1250],
  });
  assert.deepEqual(readConversation(typed, {
    ...settings, sendResourceId: 'com.example.assistant:id/send', sendLabel: 'Other',
  }), { input: [460, 1250], focused: true, text: command, send: [950, 1250] });
});

test('rejects another app, a title in the message area, malformed XML, and multiple composers', () => {
  const input = xml.split('\n').find((line) => line.includes('EditText'));
  for (const dump of [
    xml.replace('com.example.assistant', 'com.example.other'),
    xml.replace('[100,50][400,120]', '[100,550][400,620]'),
    xml.replace('</hierarchy>', ''),
    xml.replace('</hierarchy>', '<invalid /></hierarchy>'),
    xml.replace(input, `${input}\n${input}`),
  ]) assert.equal(readConversation(dump, settings), undefined);
});

test('requires one enabled, labeled send control beside the composer', () => {
  const button = xml.match(/    <node class="android.widget.ImageButton"[\s\S]*?    <\/node>/)[0];
  for (const invalid of [
    button.replace('enabled="true"', 'enabled="false"'),
    button.replace('content-desc="Send"', 'content-desc="Record"'),
    button.replace('[900,1200][1000,1300]', '[900,1400][1000,1500]'),
    `${button}\n${button}`,
  ]) assert.equal(readConversation(xml.replace(button, invalid), settings).send, undefined);
});

test('allows only safe ASCII room IDs and cursor tokens', () => {
  assert.equal(wakeCommand('demo', 42), command);
  assert.equal(wakeCommand('channel-1', '1700000000.000001'), 'check room channel-1 since 1700000000.000001');
  for (const room of ['방', '-demo', 'demo room', 'demo;whoami', 'demo%s', 'demo\n']) {
    assert.equal(wakeCommand(room, 42), undefined);
  }
  for (const cursor of [-1, {}, null, Number.MAX_SAFE_INTEGER + 1, 'bad&cursor']) {
    assert.equal(wakeCommand('demo', cursor), undefined);
  }
});

function mockWaker(screens, onTap = () => {}) {
  const commands = [];
  const run = async (file, args) => {
    assert.equal(file, settings.adbPath);
    assert.deepEqual(args.slice(0, 3), ['-s', settings.deviceId, 'shell']);
    const shell = args.slice(3);
    commands.push(shell);
    if (shell[0].includes('uiautomator dump')) return { stdout: screens.shift() };
    if (shell.join(' ') === 'input tap 950 1250') onTap();
    return { stdout: '' };
  };
  const waker = createAndroidWaker(settings, '.', run);
  assert.equal(waker.cooldownMs, 12000);
  return { commands, wake: (beforeSend) => waker.wake({ room: 'demo', since: 42 }, new AbortController().signal, beforeSend) };
}

test('checks the screen around text entry and reserves the attempt before tapping send', async () => {
  let reserved = false;
  const { commands, wake } = mockWaker([unfocused, xml, typed], () => assert.equal(reserved, true));
  await wake(() => { reserved = true; });
  assert.deepEqual(commands.map(([operation, action]) => [operation.startsWith('trap ') ? 'dump' : operation, action]), [
    ['input', 'keyevent'], ['am', 'start'], ['dump', undefined], ['input', 'tap'],
    ['dump', undefined], ['input', 'text'], ['dump', undefined], ['input', 'tap'],
  ]);
  assert.deepEqual(commands[5], ['input', 'text', 'check%sroom%sdemo%ssince%s42']);
});

test('stops before sending if the screen changes, there is a draft, or typed text differs', async () => {
  for (const screens of [[typed], [xml, unfocused], [xml, xml, xml], [xml, xml, typed.replace('Send', 'Record')]]) {
    const { commands, wake } = mockWaker(screens, () => assert.fail('Tapped send'));
    await assert.rejects(wake(() => assert.fail('Reserved a send attempt')));
    assert.ok(!commands.some((args) => args.join(' ') === 'input tap 950 1250'));
  }
});
