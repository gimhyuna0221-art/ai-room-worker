import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { extractNodeEntryFromCmd, findCommandOnPath, resolveAgentConfig } from './agent-cli.mjs';
import { checkAppOnlyWaker, checkNodeVersion, formatDoctorReport, runDoctor } from './doctor.mjs';
import { createPrompter, runSetup } from './setup.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ai-room-worker-test-'));
}

test('extractNodeEntryFromCmd resolves npm .cmd wrapper JS target and resolveAgentConfig wraps with node', () => {
  const dir = makeTempDir();
  try {
    const jsPath = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    fs.mkdirSync(path.dirname(jsPath), { recursive: true });
    fs.writeFileSync(jsPath, '// entry\n', 'utf8');
    const cmdPath = path.join(dir, 'codex.cmd');
    fs.writeFileSync(cmdPath, '@ECHO off\r\n"%_prog%" "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n', 'utf8');

    const extracted = extractNodeEntryFromCmd(cmdPath);
    assert.equal(extracted, jsPath);

    const found = findCommandOnPath('codex', {
      platform: 'win32',
      env: { PATH: dir, PATHEXT: '.EXE;.CMD' },
    });
    assert.equal(found.path, cmdPath);
    assert.equal(found.isWrapper, true);
    assert.equal(found.nodeEntry, jsPath);

    const resolved = resolveAgentConfig({
      agent: 'codex',
      agentArgs: ['exec', '-'],
      promptVia: 'stdin',
      isWrapper: true,
      nodeEntry: jsPath,
    });
    assert.deepEqual(resolved, {
      agent: 'node',
      agentArgs: [jsPath, 'exec', '-'],
      promptVia: 'stdin',
      wrappedViaNode: true,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createPrompter masks secret input in TTY mode and handles backspace and bracketed paste', async () => {
  const input = new EventEmitter();
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = (flag) => { input.isRaw = flag; };
  input.resume = () => {};
  input.pause = () => {};

  let written = '';
  const output = { write: (chunk) => { written += chunk; } };
  const prompter = createPrompter(input, output);

  const secretPromise = prompter.askSecret('Token: ');
  input.emit('data', Buffer.from('\x1b[200~secX'));
  input.emit('data', Buffer.from('\u007f')); // backspace 'X'
  input.emit('data', Buffer.from('ret-123\x1b[201~\r'));

  const secret = await secretPromise;
  prompter.close();

  assert.equal(secret, 'secret-123');
  assert.equal(input.isRaw, false);
  assert.ok(!written.includes('secret-123'), 'Secret must never appear in terminal output');
  assert.ok(written.includes('*'), 'Masked characters should be printed');
});

test('runSetup generates config.json, key.txt, and ROLE.md without echoing secret', async () => {
  const dir = makeTempDir();
  try {
    const configPath = path.join(dir, 'config.json');
    const input = new PassThrough();
    let outText = '';
    const output = new PassThrough();
    output.on('data', (chunk) => { outText += chunk.toString('utf8'); });

    const fakeSecret = 'super-secret-room-key-999';
    const answers = [
      '1',                          // target AI: CLI / API / webhook
      '1',                          // Q3: continue local PC worker setup
      '1',                          // secretary-room
      '@mybot',                     // leading @ should be stripped
      'https://rooms.example.com',  // base URL
      'general, dev',               // rooms
      fakeSecret,                   // masked key
      '2',                          // Claude Code
    ];
    input.end(answers.join('\n') + '\n');

    const detectedClis = [
      { id: 'codex', label: 'Codex', agent: 'codex', agentArgs: ['exec', '-'], promptVia: 'stdin', installed: false },
      { id: 'claude', label: 'Claude Code', agent: 'claude', agentArgs: ['-p'], promptVia: 'stdin', installed: true, path: '/usr/bin/claude' },
    ];

    const result = await runSetup({ input, output, configPath, detectedClis, platform: 'win32' });
    assert.equal(result.requiredPath, 'local-pc');
    assert.equal(result.configWritten, true);
    assert.equal(result.config.adapter, 'secretary-room');
    assert.equal(result.config['secretary-room'].base, 'https://rooms.example.com');
    assert.equal(result.config.me, 'mybot');
    assert.deepEqual(result.config.rooms, ['general', 'dev']);
    assert.equal(result.config.agent, 'claude');
    assert.deepEqual(result.config.agentArgs, ['-p']);
    assert.equal(result.config.promptVia, 'stdin');

    assert.equal(fs.readFileSync(path.join(dir, 'key.txt'), 'utf8').trim(), fakeSecret);
    const roleText = fs.readFileSync(path.join(dir, 'ROLE.md'), 'utf8');
    assert.ok(roleText.includes('mybot'));
    assert.ok(!roleText.includes('<이름>'));
    assert.ok(!outText.includes(fakeSecret), 'Secret must not appear in setup output');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runSetup routes Pickle/Muse to app-only crossroads, blocks cloud-only finish, and connects Oracle path to deploy/oracle/README.md', async () => {
  // 1) Pickle -> attempt "cloud" (blocked) -> Q2 "2" (Oracle) -> decline config now -> stops with Oracle guide, no config written
  {
    const dir = makeTempDir();
    try {
      const configPath = path.join(dir, 'config.json');
      const input = new PassThrough();
      let outText = '';
      const output = new PassThrough();
      output.on('data', (chunk) => { outText += chunk.toString('utf8'); });

      input.end([
        '피클',         // target AI: Pickle
        'cloudflare',   // blocked!
        '2',            // Q2: no spare Android phone -> Oracle virtual phone
        'n',            // stop after reading deploy/oracle/README.md
      ].join('\n') + '\n');

      const result = await runSetup({ input, output, configPath, detectedClis: [], platform: 'win32' });
      assert.equal(result.requiredPath, 'oracle');
      assert.equal(result.targetAi, 'pickle');
      assert.equal(result.configWritten, false);
      assert.equal(result.blockedCloudOnly, true);
      assert.ok(result.guidePath.endsWith(path.join('deploy', 'oracle', 'README.md')));
      assert.equal(fs.existsSync(configPath), false, 'Must not write cloud-only or non-waker config.json');
      assert.ok(outText.includes('[차단]'));
      assert.ok(outText.includes('deploy/oracle/README.md'));
      assert.ok(outText.includes('이 경우 필수'));
      assert.ok(outText.includes('Experimental'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 2) Pickle -> Q2 "2" (Oracle) -> "y" (pre-generate Oracle waker config.json)
  {
    const dir = makeTempDir();
    try {
      const configPath = path.join(dir, 'config.json');
      const input = new PassThrough();
      let outText = '';
      const output = new PassThrough();
      output.on('data', (chunk) => { outText += chunk.toString('utf8'); });

      input.end([
        '3',            // target AI: Pickle
        '2',            // Q2: Oracle virtual phone
        'y',            // pre-generate Oracle waker config
        'file',         // adapter
        '',             // default me: pickle
        '',             // default directory
        '',             // default room: demo
        '',             // default deviceId: 127.0.0.1:5555
        '',             // default appPackage: com.pickle.client
        '',             // default conversationText: Pickle
        '',             // default verifyText: Pickle
        '',             // default sendLabel: Send
        '',             // default contextMode: compact
      ].join('\n') + '\n');

      const result = await runSetup({ input, output, configPath, detectedClis: [], platform: 'linux' });
      assert.equal(result.requiredPath, 'oracle');
      assert.equal(result.configWritten, true);
      assert.equal(result.config.me, 'pickle');
      assert.equal(result.config.waker.deviceId, '127.0.0.1:5555');
      assert.equal(result.config.waker.targets.pickle.appPackage, 'com.pickle.client');
      assert.equal(checkAppOnlyWaker(result.config), undefined);
      assert.ok(outText.includes('deploy/oracle/README.md'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 3) Muse -> Q2 "1" (always-on Android phone waker path)
  {
    const dir = makeTempDir();
    try {
      const configPath = path.join(dir, 'config.json');
      const input = new PassThrough();
      const output = new PassThrough();

      input.end([
        'muse',              // target AI: Muse
        '1',                 // Q2: always-on Android phone -> waker
        'file',              // adapter
        '',                  // default me: muse
        '',                  // default directory
        '',                  // default room: demo
        'R3CN1234567',       // phone ADB serial
        'com.example.muse',  // appPackage
        '',                  // default conversationText: Muse
        '',                  // default verifyText: Muse
        '',                  // default sendLabel: Send
        'compact',           // contextMode
      ].join('\n') + '\n');

      const result = await runSetup({ input, output, configPath, detectedClis: [], platform: 'linux' });
      assert.equal(result.requiredPath, 'waker');
      assert.equal(result.targetAi, 'muse');
      assert.equal(result.configWritten, true);
      assert.equal(result.config.waker.deviceId, 'R3CN1234567');
      assert.equal(result.config.waker.targets.muse.appPackage, 'com.example.muse');
      assert.equal(checkAppOnlyWaker(result.config), undefined);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 4) Safeguard: user picks CLI/API first, then enters "@피클" as me -> automatically diverts to Q2 crossroads
  {
    const dir = makeTempDir();
    try {
      const configPath = path.join(dir, 'config.json');
      const input = new PassThrough();
      let outText = '';
      const output = new PassThrough();
      output.on('data', (chunk) => { outText += chunk.toString('utf8'); });

      input.end([
        '1',      // target AI: CLI / API
        '1',      // Q3: local PC
        'file',   // adapter
        '@피클',  // app-only AI name triggers automatic diversion!
        '2',      // Q2: Oracle virtual phone
        'n',      // stop without writing broken config
      ].join('\n') + '\n');

      const result = await runSetup({ input, output, configPath, detectedClis: [], platform: 'win32' });
      assert.equal(result.requiredPath, 'oracle');
      assert.equal(result.configWritten, false);
      assert.equal(result.blockedCloudOnly, true);
      assert.equal(fs.existsSync(configPath), false);
      assert.ok(outText.includes('[자동 감지]'));
      assert.ok(outText.includes('deploy/oracle/README.md'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('runDoctor passes offline with file adapter and node CLI', async () => {
  const dir = makeTempDir();
  try {
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify({
      adapter: 'file',
      file: { directory: 'local-chat', rooms: ['demo'] },
      me: 'worker',
      workdir: '.',
      agent: process.execPath,
      agentArgs: ['-e', 'process.exit(0)'],
      promptVia: 'stdin',
      intervalSec: 2,
    }), 'utf8');
    fs.writeFileSync(path.join(dir, 'ROLE.md'), '# role\n', 'utf8');

    const report = await runDoctor({ args: ['--config', configPath] });
    assert.equal(report.ok, true, formatDoctorReport(report));
    assert.equal(report.results.find((r) => r.id === 'node').status, 'pass');
    assert.equal(report.results.find((r) => r.id === 'config').status, 'pass');
    assert.equal(report.results.find((r) => r.id === 'connection').status, 'pass');
    assert.equal(report.results.find((r) => r.id === 'cli').status, 'pass');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runDoctor reports bilingual fixes for old Node, 401 connection failure, and Windows .cmd wrapper', async () => {
  const oldNode = checkNodeVersion('16.20.0');
  assert.equal(oldNode.status, 'fail');
  assert.ok(oldNode.fixKo && oldNode.fixEn);

  const dir = makeTempDir();
  try {
    const fakeKit = {
      name: 'secretary-room',
      directory: dir,
      configPath: path.join(dir, 'config.json'),
      config: {
        adapter: 'secretary-room',
        me: 'worker',
        workdir: '.',
        agent: 'codex',
        agentArgs: ['exec', '-'],
        promptVia: 'stdin',
      },
      adapter: {
        async listRooms() {
          throw new Error('HTTP 401');
        },
        async readSince() {
          throw new Error('should not be called');
        },
      },
    };

    const report = await runDoctor({
      nodeVersion: '20.11.0',
      loadKit: async () => fakeKit,
      platform: 'win32',
      probeExecutable: async () => ({ ok: false, error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }) }),
      findCommandOnPath: () => ({ path: 'C:\\npm\\codex.cmd', isWrapper: true, nodeEntry: 'C:\\npm\\codex.js' }),
    });

    assert.equal(report.ok, false);
    const conn = report.results.find((r) => r.id === 'connection');
    assert.equal(conn.status, 'fail');
    assert.ok(conn.fixKo.includes('SECRETARY_ROOM_KEY'));
    assert.ok(conn.fixEn.includes('SECRETARY_ROOM_KEY'));

    const cli = report.results.find((r) => r.id === 'cli');
    assert.equal(cli.status, 'fail');
    assert.ok(cli.fixKo.includes('node setup.mjs'));
    assert.ok(cli.fixEn.includes('node setup.mjs'));

    const formatted = formatDoctorReport(report);
    assert.ok(formatted.includes('해결(KO):'));
    assert.ok(formatted.includes('Fix (EN):'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cli.mjs help and launcher script line endings are valid', () => {
  const help = spawnSync(process.execPath, ['cli.mjs', '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes('ai-room-worker setup'));
  assert.ok(help.stdout.includes('ai-room-worker start'));
  assert.ok(help.stdout.includes('ai-room-worker doctor'));

  const bad = spawnSync(process.execPath, ['cli.mjs', 'nonexistent-subcmd'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);

  const startSh = fs.readFileSync('start.sh', 'utf8');
  assert.ok(startSh.startsWith('#!/bin/sh\n'), 'start.sh must start with LF shebang');
  assert.ok(!startSh.includes('\r'), 'start.sh must use LF line endings');

  const cliSource = fs.readFileSync('cli.mjs', 'utf8');
  assert.ok(cliSource.startsWith('#!/usr/bin/env node\n'), 'cli.mjs must start with LF shebang');

  const startCmd = fs.readFileSync('start.cmd', 'utf8');
  assert.ok(startCmd.includes('@echo off'));
  assert.ok(startCmd.includes('node watch.mjs'));
});

test('runDoctor reports required error when an app-only AI target is configured without waker/Oracle, and passes when waker/Oracle is set or non-app AI', async () => {
  // Non-app-only AI names (including substrings like "museum") should not trigger error
  assert.equal(checkAppOnlyWaker({ me: 'worker', mentions: ['@worker'] }), undefined);
  assert.equal(checkAppOnlyWaker({ me: 'museum-guide', mentions: ['@amused'] }), undefined);

  // Pickle / Muse without waker or Oracle -> fail ("오류(필수)")
  const pickleErr = checkAppOnlyWaker({ me: '피클', mentions: ['@pickle'] });
  assert.equal(pickleErr.status, 'fail');
  assert.equal(pickleErr.required, true);
  assert.equal(pickleErr.id, 'waker');
  assert.ok(pickleErr.titleKo.includes('오류(필수)'));
  assert.ok(pickleErr.detailKo.includes('오류(필수)'));
  assert.ok(pickleErr.detailKo.includes('피클'));
  assert.ok(pickleErr.fixKo.includes('com.pickle.client'));
  assert.ok(pickleErr.fixKo.includes('deploy/oracle/README.md'));
  assert.ok(pickleErr.fixEn.includes('com.pickle.client'));
  assert.ok(pickleErr.fixEn.includes('deploy/oracle/README.md'));

  const museErr = checkAppOnlyWaker({ me: 'assistant', mentions: ['@뮤즈'] });
  assert.equal(museErr.status, 'fail');
  assert.ok(museErr.detailKo.includes('오류(필수)'));
  assert.ok(museErr.detailKo.includes('뮤즈'));

  // Configured waker or Oracle suppresses required error
  assert.equal(checkAppOnlyWaker({
    me: 'pickle',
    waker: {
      deviceId: '127.0.0.1:5555',
      appPackage: 'com.pickle.client',
      conversationText: 'Pickle',
    },
  }), undefined);
  assert.equal(checkAppOnlyWaker({
    me: 'pickle',
    oracle: { enabled: true },
  }), undefined);

  // End-to-end runDoctor with file adapter and Pickle target without waker -> fails overall (ok === false)
  const dir = makeTempDir();
  try {
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify({
      adapter: 'file',
      file: { directory: 'local-chat', rooms: ['demo'] },
      me: 'pickle',
      mentions: ['@피클'],
      workdir: '.',
      agent: process.execPath,
      agentArgs: ['-e', 'process.exit(0)'],
      promptVia: 'stdin',
      intervalSec: 2,
    }), 'utf8');
    fs.writeFileSync(path.join(dir, 'ROLE.md'), '# role\n', 'utf8');

    const report = await runDoctor({ args: ['--config', configPath] });
    assert.equal(report.ok, false, formatDoctorReport(report));
    const wakerCheck = report.results.find((r) => r.id === 'waker');
    assert.equal(wakerCheck.status, 'fail');
    const formatted = formatDoctorReport(report);
    assert.ok(formatted.includes('[FAIL]'));
    assert.ok(formatted.includes('오류(필수)'));

    // Also reports fail when user omits both agent and waker for Pickle
    const noAgentPath = path.join(dir, 'config-no-agent.json');
    fs.writeFileSync(noAgentPath, JSON.stringify({
      adapter: 'file',
      file: { directory: 'local-chat', rooms: ['demo'] },
      me: '피클',
      intervalSec: 2,
    }), 'utf8');
    const failReport = await runDoctor({ args: ['--config', noAgentPath] });
    assert.equal(failReport.ok, false);
    assert.equal(failReport.results.find((r) => r.id === 'waker')?.status, 'fail');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('README documents the 3-question crossroads and required paths (including Experimental Oracle required without spare phone)', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  assert.ok(readme.includes('Q1.'));
  assert.ok(readme.includes('Q2.'));
  assert.ok(readme.includes('Q3.'));
  assert.ok(readme.includes('이 경우 필수'));
  assert.ok(readme.includes('Experimental'));
  assert.ok(readme.includes('deploy/oracle/README.md'));
  assert.ok(readme.includes('클라우드(Cloudflare) 경로'));
});

test('AGENTS.md, llms.txt, and README top prompt support autonomous AI onboarding (EN/KO)', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  const readmeHead = readme.slice(0, 900);
  assert.ok(readmeHead.includes("AI에게 이 링크를 주고 'AGENTS.md 읽고 설치해 줘'라고 말하세요"));
  assert.ok(readmeHead.includes("Read AGENTS.md and set it up"));
  assert.ok(readmeHead.includes('AGENTS.md'));
  assert.ok(readmeHead.includes('llms.txt'));

  const agents = fs.readFileSync('AGENTS.md', 'utf8');
  // Bilingual sections
  assert.ok(agents.includes('## 1. Self-Identification Checklist'));
  assert.ok(agents.includes('### 1. 너 자신의 유형 판별 체크리스트'));
  // 4 AI types + honest app-only AI notice
  for (const token of [
    'Type A: PC CLI AI',
    'Type B: Cloud API / Webhook / GitHub Actions AI',
    'Type C: Inside-Messenger AI',
    'Type D: App-Only AI',
    '유형 A: PC CLI AI',
    '유형 B: 클라우드 API / 웹훅 / GitHub Actions AI',
    '유형 C: 메신저 속 AI',
    '유형 D: 앱 전용 AI',
    'cannot wake its own app by itself',
    '자기 앱을 스스로 깨울 수 없으며',
    'deploy/oracle/README.md',
    'com.pickle.client',
  ]) {
    assert.ok(agents.includes(token), `AGENTS.md missing required token: ${token}`);
  }
  // Human-only boundary, doctor self-check, completion report format
  for (const token of [
    'Login / OAuth / App Sign-in',
    'Verification Codes / 2FA / CAPTCHA',
    'Payment / Billing / Card Verification',
    'Pasting API Keys & Secrets',
    'Terms of Service & Policy Consent',
    '로그인 · OAuth · 앱 로그인',
    '인증번호 · 2FA · CAPTCHA',
    '결제 · 카드 등록 · 과금 승인',
    'API 키 · 시크릿 붙여넣기',
    '약관 동의 · 정책 확인',
    'node doctor.mjs',
    '### ai-room-worker Setup Report',
    '### ai-room-worker 설치 보고',
  ]) {
    assert.ok(agents.includes(token), `AGENTS.md missing required section token: ${token}`);
  }

  const llms = fs.readFileSync('llms.txt', 'utf8');
  assert.ok(llms.startsWith('# ai-room-worker'));
  assert.ok(llms.includes('[AGENTS.md](AGENTS.md)'));
  assert.ok(llms.includes('[README.md](README.md)'));
  // Verify every local markdown link target in llms.txt exists on disk
  for (const match of llms.matchAll(/\]\(([^)#\s]+)\)/g)) {
    const target = match[1];
    if (/^https?:\/\//i.test(target)) continue;
    assert.ok(fs.existsSync(target), `llms.txt links to missing path: ${target}`);
  }
  // Verify every local markdown link target in AGENTS.md exists on disk
  for (const match of agents.matchAll(/\]\(([^)#\s]+)\)/g)) {
    const target = match[1];
    if (/^https?:\/\//i.test(target)) continue;
    assert.ok(fs.existsSync(target), `AGENTS.md links to missing path: ${target}`);
  }
});
