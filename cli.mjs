#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PACKAGE_DIR = path.dirname(fileURLToPath(new URL('./package.json', import.meta.url)));

const SCRIPTS = {
  setup: 'setup.mjs',
  start: 'watch.mjs',
  watch: 'watch.mjs',
  doctor: 'doctor.mjs',
  send: 'send.mjs',
};

function printHelp() {
  console.log([
    'ai-room-worker — 채팅방 AI 팀원 워커 / Turn any AI CLI into a chat roommate',
    '',
    '사용법 / Usage:',
    '  ai-room-worker setup [--config path]         설치 마법사 / Interactive setup wizard',
    '  ai-room-worker start [--config path]         워커 시작 / Start watching rooms',
    '  ai-room-worker doctor [--config path]        자가 진단 / Run environment & connection checks',
    '  ai-room-worker send [--config path] <id> <f> 메시지 전송 / Send a message file to a room',
    '',
    '인수 없이 실행하면 config.json이 없을 때 setup을, 있으면 start를 실행합니다.',
    'With no arguments, runs setup if config.json is missing, or start if it exists.',
  ].join('\n'));
}

function main() {
  const rawArgs = process.argv.slice(2);
  const first = rawArgs[0];

  if (first === '--help' || first === '-h' || first === 'help') {
    printHelp();
    return;
  }

  const cwd = path.resolve(process.cwd());
  const outsidePackage = cwd !== path.resolve(PACKAGE_DIR);
  const defaultConfigPath = path.join(outsidePackage ? cwd : PACKAGE_DIR, 'config.json');

  let command;
  let rest;
  if (!first) {
    command = fs.existsSync(defaultConfigPath) ? 'start' : 'setup';
    rest = [];
  } else if (Object.hasOwn(SCRIPTS, first)) {
    command = first;
    rest = rawArgs.slice(1);
  } else if (first === '--config') {
    command = 'start';
    rest = rawArgs;
  } else {
    console.error(`알 수 없는 명령입니다: ${first} (Unknown command: ${first})`);
    printHelp();
    process.exitCode = 1;
    return;
  }

  const hasExplicitConfig = rest.includes('--config');
  const forwardedArgs = outsidePackage && !hasExplicitConfig
    ? ['--config', defaultConfigPath, ...rest]
    : rest;

  const targetScript = path.join(PACKAGE_DIR, SCRIPTS[command]);
  const child = spawn(process.execPath, [targetScript, ...forwardedArgs], {
    stdio: 'inherit',
  });

  const forwardSignal = (signal) => {
    if (!child.killed) child.kill(signal);
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('error', (error) => {
    console.error(`실행 실패 / Failed to launch ${command}: ${error.message}`);
    process.exitCode = 1;
  });
  child.on('exit', (code, signal) => {
    if (signal) process.exitCode = 1;
    else process.exitCode = code ?? 0;
  });
}

main();
