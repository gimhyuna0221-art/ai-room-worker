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

test('runDoctor warns when an app-only AI target is configured without waker, and stays quiet when waker is set or non-app AI', async () => {
  // Non-app-only AI names (including substrings like "museum") should not trigger warning
  assert.equal(checkAppOnlyWaker({ me: 'worker', mentions: ['@worker'] }), undefined);
  assert.equal(checkAppOnlyWaker({ me: 'museum-guide', mentions: ['@amused'] }), undefined);

  // Pickle / Muse without waker -> warn
  const pickleWarn = checkAppOnlyWaker({ me: '피클', mentions: ['@pickle'] });
  assert.equal(pickleWarn.status, 'warn');
  assert.equal(pickleWarn.id, 'waker');
  assert.ok(pickleWarn.detailKo.includes('피클'));
  assert.ok(pickleWarn.fixKo.includes('com.pickle.client'));
  assert.ok(pickleWarn.fixEn.includes('com.pickle.client'));

  const museWarn = checkAppOnlyWaker({ me: 'assistant', mentions: ['@뮤즈'] });
  assert.equal(museWarn.status, 'warn');
  assert.ok(museWarn.detailKo.includes('뮤즈'));

  // Configured waker suppresses warning
  assert.equal(checkAppOnlyWaker({
    me: 'pickle',
    waker: {
      deviceId: '127.0.0.1:5555',
      appPackage: 'com.pickle.client',
      conversationText: 'Pickle',
    },
  }), undefined);

  // End-to-end runDoctor with file adapter and Pickle target without waker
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
    assert.equal(report.ok, true, formatDoctorReport(report));
    const wakerCheck = report.results.find((r) => r.id === 'waker');
    assert.equal(wakerCheck.status, 'warn');
    const formatted = formatDoctorReport(report);
    assert.ok(formatted.includes('[WARN] 앱 전용 AI 깨우기 설정 (waker)'));

    // Also warns when user omits both agent and waker for Pickle
    const noAgentPath = path.join(dir, 'config-no-agent.json');
    fs.writeFileSync(noAgentPath, JSON.stringify({
      adapter: 'file',
      file: { directory: 'local-chat', rooms: ['demo'] },
      me: '피클',
      intervalSec: 2,
    }), 'utf8');
    const failReport = await runDoctor({ args: ['--config', noAgentPath] });
    assert.equal(failReport.ok, false);
    assert.equal(failReport.results.find((r) => r.id === 'waker')?.status, 'warn');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
