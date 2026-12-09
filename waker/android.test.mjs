import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ADB_KEYBOARD_IME,
  DEFAULT_CONTEXT_MODE,
  createAndroidWaker,
  formatWakeMessage,
  wakeCommand,
} from './android.mjs';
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

const koreanXml = readFileSync(new URL('./fixtures/korean-app.xml', import.meta.url), 'utf8');

function escapeXmlAttr(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\n', '&#10;');
}

function withKoreanText(text, focused = true) {
  return koreanXml
    .replace('showing-hint-text="true"', 'showing-hint-text="false"')
    .replace('focused="true"', `focused="${focused}"`)
    .replace('text="메시지를 입력하세요"', `text="${escapeXmlAttr(text)}"`);
}

test('readConversation verifies Korean sample XML and verifyText (and ignores EditText spoofing)', () => {
  const target = {
    appPackage: 'com.example.pickle',
    conversationText: '피클 AI',
    verifyText: ['AI 어시스턴트', '온라인'],
    sendLabel: '보내기',
  };
  assert.deepEqual(readConversation(koreanXml, target), {
    input: [460, 1800],
    focused: true,
    text: '',
    send: [970, 1800],
  });

  // Missing verifyText rejects screen
  assert.equal(readConversation(koreanXml, { ...target, verifyText: '존재하지 않는 문구' }), undefined);

  // Text appearing only inside EditText must NOT satisfy verifyText
  const spoofed = withKoreanText('존재하지 않는 문구');
  assert.equal(readConversation(spoofed, { ...target, verifyText: '존재하지 않는 문구' }), undefined);
});

test('formatWakeMessage defaults to compact and supports signal, compact, and full modes', () => {
  assert.equal(DEFAULT_CONTEXT_MODE, 'compact');

  const entry = {
    room: 'dev-room',
    roomName: '개발방',
    since: 120,
    before: [
      { author: 'old', body: '너무 예전 메시지라 요약에서 빠져야 함' },
      { author: 'alice', body: '오늘 배포 일정\n정리할게요' },
      { author: 'bob', body: 'API 스펙은 v2로 확정됐습니다' },
      { author: 'carol', body: '가'.repeat(80) },
    ],
    calls: [
      { author: 'alice', body: '@피클 배포 체크리스트 전체 정리해 줘\n빠진 항목도 확인해 줘' },
    ],
    messages: [
      { author: 'alice', body: '오늘 배포 일정\n정리할게요' },
      { author: 'bob', body: 'API 스펙은 v2로 확정됐습니다' },
      { author: 'alice', body: '@피클 배포 체크리스트 전체 정리해 줘\n빠진 항목도 확인해 줘' },
    ],
  };

  // signal mode
  assert.equal(formatWakeMessage(entry, 'signal'), 'check room dev-room since 120');

  // compact mode (default): 1-line summary of last 3 preceding msgs + full call + since hint
  const compact = formatWakeMessage(entry);
  const lines = compact.split('\n');
  assert.ok(lines[0].startsWith('[방 개발방 (dev-room)] 앞 요약: '), 'first line must have room and 1-line summary');
  assert.ok(!lines[0].includes('너무 예전 메시지'), 'summary must keep only last 2~3 preceding messages');
  assert.ok(lines[0].includes('alice: 오늘 배포 일정 정리할게요'), 'multiline preceding message must be collapsed to one line');
  assert.ok(lines[0].includes('bob: API 스펙은 v2로 확정됐습니다'));
  assert.ok(lines[0].includes('…'), 'long preceding message should be truncated');
  assert.ok(compact.includes('alice: @피클 배포 체크리스트 전체 정리해 줘\n빠진 항목도 확인해 줘'), 'full calling message must be preserved');
  assert.equal(lines.at(-1), '더 필요하면 since 120 읽기');

  // compact without preceding messages
  const noBefore = formatWakeMessage({
    room: 'demo',
    since: 7,
    call: { author: 'user', body: '@피클 안녕' },
  }, 'compact');
  assert.equal(noBefore, '[방 demo]\nuser: @피클 안녕\n더 필요하면 since 7 읽기');

  // compact without any message payload falls back to signal
  assert.equal(formatWakeMessage({ room: 'demo', since: 42 }, 'compact'), 'check room demo since 42');

  // full mode
  const full = formatWakeMessage(entry, 'full');
  assert.ok(full.startsWith('[방 개발방 (dev-room) / since 120]\n'));
  assert.ok(full.includes('bob: API 스펙은 v2로 확정됐습니다'));
  assert.ok(full.includes('@피클 배포 체크리스트 전체 정리해 줘'));
});

test('supports per-target config (appPackage, conversationText, verifyText, mentions) and Korean clipboard paste', async () => {
  const multiSettings = {
    adbPath: 'adb',
    deviceId: '127.0.0.1:5555',
    cooldownSec: 30,
    targets: {
      pickle: {
        mentions: ['@피클'],
        appPackage: 'com.example.pickle',
        conversationText: '피클 AI',
        verifyText: 'AI 어시스턴트',
        sendLabel: '보내기',
        contextMode: 'compact',
      },
      whatsapp: {
        mentions: ['@wa'],
        appPackage: 'com.whatsapp',
        conversationText: 'Room & Assistant',
        sendLabel: 'Send',
        contextMode: 'signal',
      },
    },
  };

  const entry = {
    room: 'demo',
    since: 55,
    target: 'pickle',
    before: [{ author: 'min', body: '일정 확인' }],
    calls: [{ author: 'kim', body: '@피클 요약해 줘; $(rm -rf /)' }],
  };
  const expectedText = formatWakeMessage(entry, 'compact');
  const expectedB64 = Buffer.from(expectedText, 'utf8').toString('base64');

  const koreanUnfocused = koreanXml.replace('focused="true"', 'focused="false"');
  const koreanReady = withKoreanText(expectedText, true);
  const screens = [koreanUnfocused, koreanXml, koreanReady];
  const commands = [];
  let sent = false;

  const run = async (_file, args) => {
    const shell = args.slice(3);
    commands.push(shell);
    if (shell[0].includes('uiautomator dump')) return { stdout: screens.shift() };
    if (shell.join(' ') === 'input tap 970 1800') sent = true;
    return { stdout: '' };
  };

  const waker = createAndroidWaker(multiSettings, '.', run);
  assert.equal(waker.contextMode, 'compact');

  // Target routing check
  const routed = waker.selectTargetsForMessages('demo', [
    { author: 'kim', body: '@피클 요약해 줘' },
    { author: 'lee', body: '일반 대화' },
  ], new Set(['app-assistant']), ['@app-assistant']);
  assert.equal(routed.length, 1);
  assert.equal(routed[0].target, 'pickle');

  let reserved = false;
  await waker.wake(entry, new AbortController().signal, () => { reserved = true; });
  assert.equal(reserved, true);
  assert.equal(sent, true);

  // Ensure shell injection characters never appear raw in ADB shell commands; base64 is used instead.
  const clipCmd = commands.find((cmd) => cmd[0].includes('cmd clipboard set-text'));
  assert.ok(clipCmd, 'expected clipboard set-text command');
  assert.ok(clipCmd[0].includes(expectedB64), 'text must be passed via base64');
  assert.ok(!clipCmd[0].includes('rm -rf'), 'raw user text must never be interpolated into shell command');
  assert.ok(commands.some((cmd) => cmd.join(' ') === 'input keyevent KEYCODE_PASTE'));
});

test('falls back to ADBKeyboard when clipboard paste is unavailable, and guides user when both fail', async () => {
  const pickleSettings = {
    adbPath: 'adb',
    deviceId: '127.0.0.1:5555',
    appPackage: 'com.example.pickle',
    conversationText: '피클 AI',
    verifyText: 'AI 어시스턴트',
    sendLabel: '보내기',
    cooldownSec: 10,
  };
  const entry = {
    room: 'demo',
    since: 10,
    call: { author: 'kim', body: '@피클 한국어 테스트' },
  };
  const expectedText = formatWakeMessage(entry, 'compact');
  const expectedB64 = Buffer.from(expectedText, 'utf8').toString('base64');

  // Case 1: Clipboard fails -> ADBKeyboard succeeds
  {
    const screens = [koreanXml, koreanXml, withKoreanText(expectedText, true)];
    const commands = [];
    let tappedSend = false;
    const run = async (_file, args) => {
      const shell = args.slice(3);
      commands.push(shell);
      if (shell[0].includes('uiautomator dump')) return { stdout: screens.shift() };
      if (shell[0].includes('cmd clipboard')) return { stdout: 'Unknown command: clipboard' };
      if (shell.join(' ') === 'ime list -s') return { stdout: `${ADB_KEYBOARD_IME}\n` };
      if (shell.join(' ') === 'input tap 970 1800') tappedSend = true;
      return { stdout: 'Broadcast completed: result=0' };
    };
    const waker = createAndroidWaker(pickleSettings, '.', run);
    await waker.wake(entry, new AbortController().signal, () => {});
    assert.equal(tappedSend, true);
    assert.ok(commands.some((cmd) => cmd.join(' ') === `am broadcast -a ADB_INPUT_B64 --es msg ${expectedB64}`));
  }

  // Case 2: Both clipboard and ADBKeyboard fail -> rejects with actionable guidance, never taps Send
  {
    const screens = [koreanXml, koreanXml];
    const run = async (_file, args) => {
      const shell = args.slice(3);
      if (shell[0].includes('uiautomator dump')) return { stdout: screens.shift() };
      if (shell[0].includes('cmd clipboard')) return { stdout: "Can't find service: clipboard" };
      if (shell.join(' ') === 'ime list -s') return { stdout: 'com.android.inputmethod.latin/.LatinIME\n' };
      if (shell.join(' ') === 'input tap 970 1800') assert.fail('Must not tap send when Korean input fails');
      return { stdout: '' };
    };
    const waker = createAndroidWaker(pickleSettings, '.', run);
    await assert.rejects(
      waker.wake(entry, new AbortController().signal, () => assert.fail('Must not reserve send on failure')),
      (error) => {
        assert.match(error.message, /ADBKeyboard/);
        assert.match(error.message, /com\.android\.adbkeyboard\/\.AdbIME/);
        assert.match(error.message, /signal/);
        return true;
      },
    );
  }
});

test('deploy/oracle files exist with valid line endings, localhost bindings, and required cautions', () => {
  const setupSh = readFileSync(new URL('../deploy/oracle/setup.sh', import.meta.url), 'utf8');
  assert.ok(setupSh.startsWith('#!/usr/bin/env bash\n'), 'setup.sh must start with LF shebang');
  assert.ok(!setupSh.includes('\r'), 'setup.sh must use LF line endings');
  assert.ok(setupSh.includes('127.0.0.1:5555'));
  assert.ok(setupSh.includes('ws-scrcpy'));

  const compose = readFileSync(new URL('../deploy/oracle/docker-compose.yml', import.meta.url), 'utf8');
  assert.ok(compose.includes('redroid/redroid'));
  assert.ok(compose.includes('127.0.0.1:5555:5555'));

  const oracleReadme = readFileSync(new URL('../deploy/oracle/README.md', import.meta.url), 'utf8');
  assert.ok(oracleReadme.includes('experimental'));
  assert.ok(oracleReadme.includes('검증 안 됨'));
  assert.ok(oracleReadme.includes('GMS'));
  assert.ok(oracleReadme.includes('https://github.com/remote-android/redroid-doc'));

  const exampleCfg = JSON.parse(readFileSync(new URL('./config.example.json', import.meta.url), 'utf8'));
  assert.equal(exampleCfg.waker.contextMode, 'compact');
  assert.ok(exampleCfg.waker.targets.assistant.verifyText);
  assert.equal(exampleCfg.waker.targets.pickle.appPackage, 'com.pickle.client');
  assert.equal(exampleCfg.waker.targets.pickle.contextMode, 'compact');
  assert.ok(exampleCfg.waker.targets.pickle.verifyText);
  const exampleWaker = createAndroidWaker(exampleCfg.waker, '.');
  assert.equal(exampleWaker.resolveTarget('pickle').appPackage, 'com.pickle.client');
});
