import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { check, errorText, loadKit } from './runtime.mjs';
import { createAndroidWaker, wakeCommand } from './waker/android.mjs';

const sendPath = fileURLToPath(new URL('./send.mjs', import.meta.url));

function readOptional(file) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

function loadState(file, name, appWaker) {
  const emptyWakeState = { pending: [], nextWakeAt: 0 };
  const saved = readOptional(file);
  if (saved === undefined) return { cursors: new Map(), wakeState: emptyWakeState };
  const data = JSON.parse(saved);
  check(data && typeof data === 'object' && !Array.isArray(data), 'cursors.json 형식이 올바르지 않습니다.');
  if (data.version === 1) {
    check(data.cursors && typeof data.cursors === 'object' && !Array.isArray(data.cursors), 'cursors.json 형식이 올바르지 않습니다.');
    const wakeState = (appWaker && data.adapter === name ? data.waker : undefined) ?? emptyWakeState;
    check(Array.isArray(wakeState.pending) && wakeState.pending.every((entry) =>
      wakeCommand(entry?.room, entry?.since) &&
      (entry?.target === undefined || (typeof entry.target === 'string' && entry.target.trim().length > 0))) &&
      Number.isSafeInteger(wakeState.nextWakeAt) && wakeState.nextWakeAt >= 0, 'Invalid waker state in cursors.json.');
    return { cursors: new Map(data.adapter === name ? Object.entries(data.cursors) : []), wakeState };
  }
  return { cursors: new Map(name === 'secretary-room' ? Object.entries(data) : []), wakeState: emptyWakeState };
}

function saveState(file, name, cursors, waker) {
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({ version: 1, adapter: name, cursors: Object.fromEntries(cursors), waker }) + '\n');
  fs.renameSync(temporary, file);
}

function stopAgent(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    killer.once('error', () => child.kill());
    killer.once('exit', (code) => { if (code !== 0) child.kill(); });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ }
  }
}

async function main() {
  const { adapter, name, config, directory, configPath, explicitConfig, args } = await loadKit(process.argv.slice(2));
  check(!args.length, '사용법  node watch.mjs [--config 설정파일]');
  const { me, agent, agentArgs, promptVia = 'stdin', intervalSec = 90, timeoutMin = 40 } = config;
  const appWaker = config.waker === undefined ? undefined : createAndroidWaker(config.waker, directory);
  const mentions = config.mentions ?? [typeof me === 'string' ? '@' + me : ''];
  check(typeof me === 'string' && me.trim(), 'me에 워커 이름을 지정하세요.');
  if (!appWaker) {
    check(typeof agent === 'string' && agent.trim() && Array.isArray(agentArgs) &&
      agentArgs.every((arg) => typeof arg === 'string'), 'agent와 문자열 배열 agentArgs를 지정하세요.');
    check(promptVia === 'stdin' || (promptVia === 'arg' && agentArgs.some((arg) => arg.includes('{prompt}'))),
      'promptVia는 stdin 또는 arg입니다. arg를 사용하려면 agentArgs에 {prompt}를 넣으세요.');
    check(typeof timeoutMin === 'number' && timeoutMin * 60000 >= 1 && timeoutMin * 60000 <= 2147483647,
      'timeoutMin에는 유효한 양수를 지정하세요.');
  }
  check(Array.isArray(mentions) && mentions.length && mentions.every((mention) => typeof mention === 'string' && mention.length),
    'mentions에는 하나 이상의 호출 문자열을 지정하세요.');
  check(config.ignoreAuthors === undefined || (Array.isArray(config.ignoreAuthors) &&
    config.ignoreAuthors.every((author) => typeof author === 'string')), 'ignoreAuthors에는 작성자 ID 문자열을 지정하세요.');
  const ownAuthors = new Set([me, ...(config.ignoreAuthors ?? [])]);
  check(typeof intervalSec === 'number' && intervalSec * 1000 >= 1 && intervalSec * 1000 <= 2147483647,
    'intervalSec에는 유효한 양수를 지정하세요.');

  const workdir = appWaker ? undefined : path.resolve(directory, config.workdir ?? '.');
  const cursorFile = path.join(directory, 'cursors.json');
  const log = (event) => fs.appendFileSync(path.join(directory, 'watch.log'), `${new Date().toISOString()} ${event}\n`);
  const lockFile = path.join(directory, 'watch.lock');
  try { fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log('watch.lock이 있습니다. 워커가 실행 중인지 확인하세요.');
    return;
  }
  process.once('exit', () => { try { fs.unlinkSync(lockFile); } catch { /* missing lock */ } });

  const stopping = new AbortController();
  let child;
  const stop = () => {
    stopping.abort();
    if (child) stopAgent(child);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  function wake(hits, role) {
    const sendCommand = `node "${sendPath}"${explicitConfig ? ` --config "${configPath}"` : ''}`;
    const prompt = `${role}\n\n## 지금 온 부름\n${hits.join('\n----\n')}\n\n처리하고, 답은 글 파일로 쓴 뒤 ${sendCommand} <방ID> <글파일> 로 올려라.`;
    const commandArgs = agentArgs.map((arg) => arg.replace(/\{(workdir|prompt)\}/g,
      (_, key) => key === 'workdir' ? workdir : prompt));
    return new Promise((resolve) => {
      child = spawn(agent, commandArgs, {
        cwd: workdir,
        stdio: [promptVia === 'stdin' ? 'pipe' : 'ignore', 'ignore', 'ignore'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      });
      const current = child;
      const timer = setTimeout(() => {
        log('agent timeout');
        stopAgent(current);
      }, timeoutMin * 60000);
      current.on('error', () => log('agent 실행 실패'));
      current.once('close', (code) => {
        clearTimeout(timer);
        child = undefined;
        log('agent exit ' + code);
        resolve();
      });
      current.stdin?.on('error', () => {});
      current.stdin?.end(prompt);
    });
  }

  async function setStatus(rooms, state) {
    if (!adapter.setStatus) return;
    for (const room of rooms) {
      try { await adapter.setStatus(room, state); }
      catch { log('방 상태 갱신 실패'); }
    }
  }

  let { cursors, wakeState } = loadState(cursorFile, name, appWaker);
  function commit(next, nextWakeState) {
    saveState(cursorFile, name, next, appWaker ? nextWakeState : undefined);
    cursors = next;
    wakeState = nextWakeState;
  }

  const roomFilter = new Set(config.rooms);
  const recentMessages = new Map();
  const pendingContext = new Map();
  const pendingKey = (entry) => `${entry.target ?? ''}::${entry.room}`;
  log('start pid ' + process.pid);
  while (!stopping.signal.aborted) {
    try {
      const rooms = (await adapter.listRooms()).filter((room) => !roomFilter.size || roomFilter.has(room.id));
      // Read rooms with saved cursors first so a shared update stream resumes at its saved offset.
      rooms.sort((a, b) => Number(cursors.has(b.id)) - Number(cursors.has(a.id)));
      const next = new Map();
      const hits = [];
      const hitRooms = [];
      const pending = new Map(wakeState.pending.map((entry) => [pendingKey(entry), entry]));
      for (const room of rooms) {
        if (stopping.signal.aborted) break;
        const since = cursors.get(room.id);
        const result = await adapter.readSince(room, since);
        check(result.cursor !== undefined, '어댑터가 다음 커서를 반환하지 않았습니다.');
        next.set(room.id, result.cursor);
        if (!cursors.has(room.id)) continue;
        const prior = recentMessages.get(room.id) ?? [];
        const batch = result.messages.map((message) => ({ author: message.author, body: message.body }));
        const combined = [...prior, ...batch];
        if (appWaker) {
          const matchedTargets = appWaker.selectTargetsForMessages(room.id, result.messages, ownAuthors, mentions);
          for (const { target, calls } of matchedTargets) {
            const entry = target ? { room: room.id, since, target } : { room: room.id, since };
            const key = pendingKey(entry);
            if (!pending.has(key)) {
              if (wakeCommand(room.id, since)) {
                pending.set(key, entry);
                const firstCall = calls[0];
                const batchIndex = result.messages.indexOf(firstCall);
                const callOffset = prior.length + (batchIndex >= 0 ? batchIndex : 0);
                pendingContext.set(key, {
                  roomName: room.name,
                  calls: calls.map((message) => ({ author: message.author, body: message.body })),
                  before: combined.slice(Math.max(0, callOffset - 3), callOffset),
                  messages: combined.slice(-20),
                });
              } else {
                log('Android wake skipped: unsupported room ID or cursor');
              }
            }
          }
          if (batch.length) recentMessages.set(room.id, combined.slice(-20));
          continue;
        }
        if (batch.length) recentMessages.set(room.id, combined.slice(-20));
        const calls = result.messages.filter((message) => !ownAuthors.has(message.author) &&
          mentions.some((mention) => message.body.includes(mention)));
        if (calls.length) hitRooms.push(room);
        for (const message of calls) {
          hits.push(`[방 ${room.name ?? room.id} / ${room.id}] ${message.author}: ${message.body.slice(0, 4000)}`);
        }
      }
      if (stopping.signal.aborted) break;
      const role = hits.length ? readOptional(path.join(directory, 'ROLE.md')) ?? '' : '';
      commit(next, { ...wakeState, pending: [...pending.values()] });
      if (hits.length) {
        try {
          await setStatus(hitRooms, 'working');
          if (!stopping.signal.aborted) {
            log('wake ' + hits.length);
            await wake(hits, role);
          }
        } finally {
          await setStatus(hitRooms, 'idle');
        }
      }
    } catch (error) {
      log('ERR ' + errorText(error, '읽기 또는 처리 실패'));
    }
    if (appWaker && !stopping.signal.aborted && wakeState.pending.length && Date.now() >= wakeState.nextWakeAt) {
      const [entry, ...remaining] = wakeState.pending;
      const key = pendingKey(entry);
      const wakeEntry = { ...entry, ...(pendingContext.get(key) ?? {}) };
      try {
        commit(cursors, { ...wakeState, nextWakeAt: Date.now() + appWaker.cooldownMs });
        await appWaker.wake(wakeEntry, stopping.signal, () => {
          // Persist the attempt before the tap, whose outcome may be unknown if ADB disconnects.
          pendingContext.delete(key);
          commit(cursors, { pending: remaining, nextWakeAt: Date.now() + appWaker.cooldownMs });
        });
        log('Android wake send button tapped');
      } catch (error) {
        log('Android wake stopped: ' + errorText(error, 'unexpected failure'));
      }
    }
    await delay(intervalSec * 1000, undefined, { signal: stopping.signal }).catch((error) => {
      if (error.name !== 'AbortError') throw error;
    });
  }
}

main().catch((error) => {
  console.error(errorText(error, '워커 시작 또는 실행 실패. 설정과 작업 파일을 확인하세요.'));
  process.exitCode = 1;
});
