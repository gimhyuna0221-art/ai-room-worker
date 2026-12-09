import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AI_CLI_PRESETS, findCommandOnPath } from './agent-cli.mjs';
import { check, errorText, loadKit } from './runtime.mjs';
import { createAndroidWaker } from './waker/android.mjs';

const DEFAULT_ENV_BY_ADAPTER = {
  'secretary-room': 'SECRETARY_ROOM_KEY',
  slack: 'SLACK_BOT_TOKEN',
  discord: 'DISCORD_BOT_TOKEN',
  telegram: 'TELEGRAM_BOT_TOKEN',
  http: 'WORKER_HTTP_TOKEN',
  file: undefined,
};

const APP_ONLY_AI_MATCHERS = [
  {
    nameKo: '피클(Pickle)',
    nameEn: 'Pickle',
    pattern: /(?:피클|(?:^|[^a-z])pickle(?:$|[^a-z]))/i,
  },
  {
    nameKo: '뮤즈(Muse)',
    nameEn: 'Muse',
    pattern: /(?:뮤즈|(?:^|[^a-z])muse(?:$|[^a-z]))/i,
  },
];

export function detectAppOnlyAiTargets(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  const candidates = [];
  if (typeof config.me === 'string') candidates.push(config.me);
  if (Array.isArray(config.mentions)) {
    for (const item of config.mentions) {
      if (typeof item === 'string') candidates.push(item);
    }
  }
  if (typeof config.agent === 'string') candidates.push(config.agent);
  if (typeof config.appPackage === 'string') candidates.push(config.appPackage);
  if (typeof config.target === 'string') candidates.push(config.target);
  if (typeof config.targetAi === 'string') candidates.push(config.targetAi);

  const matched = [];
  for (const ai of APP_ONLY_AI_MATCHERS) {
    if (candidates.some((value) => ai.pattern.test(value))) {
      matched.push({ nameKo: ai.nameKo, nameEn: ai.nameEn });
    }
  }
  if (!matched.length && typeof config.appPackage === 'string' && config.appPackage.trim()) {
    const pkg = config.appPackage.trim();
    matched.push({ nameKo: `앱(${pkg})`, nameEn: `app (${pkg})` });
  }
  if (!matched.length && config.appOnly === true) {
    matched.push({ nameKo: '앱 전용 AI', nameEn: 'app-only AI' });
  }
  return matched;
}

export function checkAppOnlyWaker(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return undefined;
  const hasWaker = Boolean(
    config.waker &&
    typeof config.waker === 'object' &&
    !Array.isArray(config.waker) &&
    Object.keys(config.waker).length > 0,
  );
  const hasOracle = Boolean(
    config.oracle === true ||
    (config.oracle && typeof config.oracle === 'object' && !Array.isArray(config.oracle) && Object.keys(config.oracle).length > 0),
  );
  if (hasWaker || hasOracle) return undefined;

  const detected = detectAppOnlyAiTargets(config);
  if (!detected.length) return undefined;

  const namesKo = detected.map((ai) => ai.nameKo).join(', ');
  const namesEn = detected.map((ai) => ai.nameEn).join(', ');
  return {
    id: 'waker',
    status: 'fail',
    required: true,
    titleKo: '앱 전용 AI 필수 경로 설정 — 오류(필수) (waker/오라클)',
    titleEn: 'App-only AI required path — Error (Required) (waker/Oracle)',
    detailKo: `오류(필수): 앱 전용 AI(${namesKo})가 대상으로 설정되어 있지만 waker(안드로이드 폰) 또는 오라클 가상폰 설정이 없습니다. 클라우드(Cloudflare)·API·메신저 경로로는 깨울 수 없습니다.`,
    detailEn: `Error (Required): App-only AI target (${namesEn}) is configured, but neither \`waker\` (Android phone) nor Oracle virtual phone is configured. Cloud (Cloudflare), API, and messenger paths cannot wake app-only AIs.`,
    fixKo: '늘 켜진 안드로이드 폰이 있으면 waker/config.example.json을 참고해 config.json에 waker 블록(예: Pickle은 appPackage "com.pickle.client", verifyText, contextMode "compact")을 추가하세요. 늘 켜진 폰이 없으면 오라클 가상폰 경로(deploy/oracle/README.md — Experimental, 이 경우 필수)가 필수입니다. (설치 마법사: node setup.mjs)',
    fixEn: 'If you have an always-on Android phone, add a `waker` block to config.json based on waker/config.example.json (e.g. for Pickle: appPackage "com.pickle.client", verifyText, contextMode "compact"). Without an always-on phone, the Oracle Redroid virtual phone path (deploy/oracle/README.md — Experimental, required in this case) is required. (Setup wizard: `node setup.mjs`)',
  };
}

function readRawConfigSafe(args) {
  const configPath = args[0] === '--config'
    ? (args[1] ? path.resolve(args[1]) : undefined)
    : fileURLToPath(new URL('./config.json', import.meta.url));
  if (!configPath || !fs.existsSync(configPath)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}

function parseNodeMajor(versionString) {
  const match = String(versionString).match(/^v?(\d+)/);
  return match ? Number(match[1]) : 0;
}

export function checkNodeVersion(versionString = process.versions.node) {
  const major = parseNodeMajor(versionString);
  if (major >= 18) {
    return {
      id: 'node',
      status: 'pass',
      titleKo: 'Node.js 버전',
      titleEn: 'Node.js version',
      detailKo: `v${versionString.replace(/^v/, '')} (요구: 18 이상)`,
      detailEn: `v${versionString.replace(/^v/, '')} (required: >= 18)`,
    };
  }
  return {
    id: 'node',
    status: 'fail',
    titleKo: 'Node.js 버전',
    titleEn: 'Node.js version',
    detailKo: `현재 v${versionString.replace(/^v/, '')} (18 이상 필요)`,
    detailEn: `Found v${versionString.replace(/^v/, '')} (Node.js 18+ required)`,
    fixKo: 'https://nodejs.org/ 에서 Node.js 18 이상(LTS)을 설치한 뒤 터미널을 다시 여세요.',
    fixEn: 'Install Node.js 18+ (LTS) from https://nodejs.org/ and reopen your terminal.',
  };
}

export function probeExecutable(command, args = ['--version'], options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  const cwd = options.cwd;
  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      child = spawn(command, args, {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      finish({ ok: false, error });
      return;
    }

    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, timedOut: true, stdout, stderr });
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 512) stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 512) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      finish({ ok: false, error, stdout, stderr });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish({ ok: code === 0, code, stdout, stderr });
    });
  });
}

function validateWorkerConfig(config, directory) {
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
  check(typeof intervalSec === 'number' && intervalSec * 1000 >= 1 && intervalSec * 1000 <= 2147483647,
    'intervalSec에는 유효한 양수를 지정하세요.');
  return { appWaker };
}

function connectionFixAdvice(adapterName, rawMessage) {
  const defaultEnv = DEFAULT_ENV_BY_ADAPTER[adapterName];
  const envHintKo = defaultEnv ? `환경변수 ${defaultEnv} 또는 key.txt` : 'key.txt';
  const envHintEn = defaultEnv ? `${defaultEnv} environment variable or key.txt` : 'key.txt';

  if (/401|403/.test(rawMessage)) {
    return {
      fixKo: `${envHintKo}의 토큰/열쇠가 올바르고 해당 방/채널 읽기 권한이 있는지 확인하세요.`,
      fixEn: `Verify your token/key in ${envHintEn} and ensure the bot has read permission for the room/channel.`,
    };
  }
  if (/404/.test(rawMessage)) {
    return {
      fixKo: 'config.json의 서버 주소(base/readUrl)와 방/채널 ID가 맞는지 확인하세요.',
      fixEn: 'Check the server URL (base/readUrl) and room/channel IDs in config.json.',
    };
  }
  if (/429/.test(rawMessage)) {
    return {
      fixKo: '요청 한도(Rate limit)에 걸렸습니다. 잠시 후 다시 실행하거나 intervalSec을 늘려 보세요.',
      fixEn: 'Rate limited by the service. Wait a moment and retry, or increase intervalSec.',
    };
  }
  if (/비밀값|key\.txt/.test(rawMessage)) {
    return {
      fixKo: `node setup.mjs를 실행하거나 ${envHintKo}에 토큰을 넣으세요.`,
      fixEn: `Run \`node setup.mjs\` or provide your token in ${envHintEn}.`,
    };
  }
  return {
    fixKo: `서버 주소, 네트워크 연결, ${envHintKo} 값을 확인한 뒤 다시 시도하세요. (설정 재작성: node setup.mjs)`,
    fixEn: `Check the server URL, network access, and ${envHintEn}, then retry (or rerun \`node setup.mjs\`).`,
  };
}

async function checkAiCli(config, directory, options) {
  const probe = options.probeExecutable ?? probeExecutable;
  const findCmd = options.findCommandOnPath ?? findCommandOnPath;
  const platform = options.platform ?? process.platform;

  if (config.waker !== undefined) {
    const adbSpec = config.waker.adbPath ?? 'adb';
    const adbCmd = (adbSpec.includes('/') || adbSpec.includes('\\'))
      ? path.resolve(directory, adbSpec)
      : adbSpec;
    const res = await probe(adbCmd, ['version'], { cwd: directory });
    if (res.ok) {
      const firstLine = res.stdout.trim().split(/\r?\n/)[0] || adbCmd;
      return {
        id: 'cli',
        status: 'pass',
        titleKo: '앱 깨우기 도구 (ADB)',
        titleEn: 'App waker tool (ADB)',
        detailKo: `실행 가능 (${firstLine})`,
        detailEn: `Executable (${firstLine})`,
      };
    }
    return {
      id: 'cli',
      status: 'fail',
      titleKo: '앱 깨우기 도구 (ADB)',
      titleEn: 'App waker tool (ADB)',
      detailKo: `${adbCmd} 실행 실패`,
      detailEn: `Failed to launch ${adbCmd}`,
      fixKo: 'Android Platform Tools(adb)를 설치하고 PATH에 추가하거나 waker.adbPath를 지정하세요.',
      fixEn: 'Install Android Platform Tools (adb) and add it to PATH, or set waker.adbPath.',
    };
  }

  const workdir = path.resolve(directory, config.workdir ?? '.');
  if (!fs.existsSync(workdir) || !fs.statSync(workdir).isDirectory()) {
    return {
      id: 'cli',
      status: 'fail',
      titleKo: 'AI CLI 및 작업 폴더',
      titleEn: 'AI CLI & working directory',
      detailKo: `workdir 폴더를 찾을 수 없습니다: ${workdir}`,
      detailEn: `Working directory not found: ${workdir}`,
      fixKo: 'config.json의 workdir 경로를 존재하는 폴더로 수정하세요.',
      fixEn: 'Update `workdir` in config.json to an existing directory.',
    };
  }

  const { agent, agentArgs } = config;
  const isNodeWrapper = path.basename(agent).toLowerCase().replace(/\.exe$/, '') === 'node';
  const scriptArg = isNodeWrapper && agentArgs.length > 0 && /\.(?:c|m)?js$/i.test(agentArgs[0])
    ? path.resolve(workdir, agentArgs[0])
    : undefined;

  if (scriptArg && !fs.existsSync(scriptArg)) {
    return {
      id: 'cli',
      status: 'fail',
      titleKo: 'AI CLI 실행 가능 여부',
      titleEn: 'AI CLI executable',
      detailKo: `Node 진입 스크립트를 찾을 수 없습니다: ${scriptArg}`,
      detailEn: `Node entry script not found: ${scriptArg}`,
      fixKo: 'AI CLI가 재설치되거나 경로가 바뀌었을 수 있습니다. node setup.mjs를 다시 실행해 경로를 갱신하세요.',
      fixEn: 'The AI CLI may have moved or been reinstalled. Run `node setup.mjs` again to refresh its path.',
    };
  }

  const probeArgs = scriptArg ? [scriptArg, '--version'] : ['--version'];
  const res = await probe(agent, probeArgs, { cwd: workdir });

  if (res.ok) {
    const versionLine = (res.stdout || res.stderr).trim().split(/\r?\n/)[0]?.slice(0, 80);
    const label = scriptArg ? `${agent} ${path.basename(scriptArg)}` : agent;
    return {
      id: 'cli',
      status: 'pass',
      titleKo: 'AI CLI 실행 가능 여부',
      titleEn: 'AI CLI executable',
      detailKo: versionLine ? `${label} 실행 확인 (${versionLine})` : `${label} 실행 확인`,
      detailEn: versionLine ? `${label} is executable (${versionLine})` : `${label} is executable`,
    };
  }

  if (res.error) {
    const code = res.error.code;
    const found = findCmd(agent, { platform });
    if (platform === 'win32' && found?.isWrapper) {
      const entryNoteKo = found.nodeEntry
        ? `감지된 JS 진입점: ${found.nodeEntry}. node setup.mjs를 다시 실행하면 자동으로 node 직접 실행으로 설정됩니다.`
        : 'Windows에서는 .cmd 래퍼를 직접 실행할 수 없습니다. agent를 "node"로 두고 agentArgs 첫 항목에 CLI의 .js 진입점을 넣으세요.';
      const entryNoteEn = found.nodeEntry
        ? `Detected JS entry: ${found.nodeEntry}. Re-run \`node setup.mjs\` to auto-configure launching via \`node\`.`
        : 'Windows cannot spawn .cmd wrappers directly without a shell. Set `agent` to "node" and put the CLI .js entry point first in `agentArgs`.';
      return {
        id: 'cli',
        status: 'fail',
        titleKo: 'AI CLI 실행 가능 여부',
        titleEn: 'AI CLI executable',
        detailKo: `${agent}가 Windows .cmd 래퍼(${found.path})로만 존재해 직접 실행할 수 없습니다 (${code}).`,
        detailEn: `${agent} is only available as a Windows .cmd wrapper (${found.path}) and cannot be spawned directly (${code}).`,
        fixKo: entryNoteKo,
        fixEn: entryNoteEn,
      };
    }

    if (code === 'EACCES') {
      return {
        id: 'cli',
        status: 'fail',
        titleKo: 'AI CLI 실행 가능 여부',
        titleEn: 'AI CLI executable',
        detailKo: `${agent} 실행 권한이 없습니다 (EACCES).`,
        detailEn: `No execute permission for ${agent} (EACCES).`,
        fixKo: `실행 권한을 부여하세요 (예: chmod +x ${agent}).`,
        fixEn: `Grant execute permission (for example, \`chmod +x ${agent}\`).`,
      };
    }

    const preset = AI_CLI_PRESETS.find((item) => item.agent === agent || item.id === agent);
    return {
      id: 'cli',
      status: 'fail',
      titleKo: 'AI CLI 실행 가능 여부',
      titleEn: 'AI CLI executable',
      detailKo: `${agent} 실행 파일을 찾을 수 없거나 실행할 수 없습니다 (${code ?? 'ERROR'}).`,
      detailEn: `Cannot find or launch \`${agent}\` (${code ?? 'ERROR'}).`,
      fixKo: preset
        ? `${preset.installKo}. 설치 후 node setup.mjs로 다시 설정할 수 있습니다.`
        : `${agent}가 설치되어 있고 PATH에 등록되어 있는지 확인하세요. (재설정: node setup.mjs)`,
      fixEn: preset
        ? `${preset.installEn}. Then rerun \`node setup.mjs\` if needed.`
        : `Ensure \`${agent}\` is installed and on your PATH (or rerun \`node setup.mjs\`).`,
    };
  }

  // Spawned successfully, but --version returned non-zero or timed out
  return {
    id: 'cli',
    status: 'warn',
    titleKo: 'AI CLI 실행 가능 여부',
    titleEn: 'AI CLI executable',
    detailKo: res.timedOut
      ? `${agent} 실행은 시작되었으나 --version 응답이 제한 시간을 초과했습니다.`
      : `${agent} 실행은 가능하지만 --version 종료 코드가 ${res.code}입니다.`,
    detailEn: res.timedOut
      ? `${agent} started, but --version timed out.`
      : `${agent} launched, but --version exited with code ${res.code}.`,
    fixKo: `터미널에서 직접 \`${agent}\`를 실행해 로그인·인증 상태를 확인하세요.`,
    fixEn: `Run \`${agent}\` directly in your terminal to verify installation and login status.`,
  };
}

export async function runDoctor(options = {}) {
  const args = options.args ?? [];
  const load = options.loadKit ?? loadKit;
  const nodeVersion = options.nodeVersion ?? process.versions.node;
  const skipNetwork = Boolean(options.skipNetwork);
  const results = [];

  // 1. Node.js version
  results.push(checkNodeVersion(nodeVersion));

  // 2. Config & key presence
  let kit;
  try {
    kit = await load(args);
    validateWorkerConfig(kit.config, kit.directory);
    results.push({
      id: 'config',
      status: 'pass',
      titleKo: '설정 파일 (config.json)',
      titleEn: 'Configuration (config.json)',
      detailKo: `어댑터=${kit.name}, 이름=@${kit.config.me}, 경로=${kit.configPath}`,
      detailEn: `adapter=${kit.name}, me=@${kit.config.me}, path=${kit.configPath}`,
    });
  } catch (error) {
    const message = errorText(error, '설정을 읽거나 검증할 수 없습니다.');
    const missingFile = args[0] === '--config'
      ? args[1] && !fs.existsSync(path.resolve(args[1]))
      : !fs.existsSync(fileURLToPath(new URL('./config.json', import.meta.url)));

    results.push({
      id: 'config',
      status: 'fail',
      titleKo: '설정 파일 (config.json)',
      titleEn: 'Configuration (config.json)',
      detailKo: message,
      detailEn: missingFile
        ? 'config.json does not exist yet.'
        : `Failed to load or validate config.json (${message}).`,
      fixKo: missingFile
        ? 'node setup.mjs 를 실행해 config.json·key.txt·ROLE.md를 자동 생성하세요.'
        : 'config.json 형식·필수 항목과 key.txt(또는 환경변수)를 확인하거나 node setup.mjs를 다시 실행하세요.',
      fixEn: missingFile
        ? 'Run `node setup.mjs` to generate config.json, key.txt, and ROLE.md automatically.'
        : 'Check config.json syntax/fields and key.txt (or env vars), or rerun `node setup.mjs`.',
    });
    const fallbackConfig = kit?.config ?? (options.loadKit ? undefined : readRawConfigSafe(args));
    const appOnlyError = checkAppOnlyWaker(fallbackConfig);
    if (appOnlyError) results.push(appOnlyError);
    return { results, ok: false };
  }

  // App-only AI target without waker/Oracle required error
  const appOnlyError = checkAppOnlyWaker(kit.config);
  if (appOnlyError) results.push(appOnlyError);

  // Optional ROLE.md & watch.lock checks
  const rolePath = path.join(kit.directory, 'ROLE.md');
  if (!fs.existsSync(rolePath)) {
    results.push({
      id: 'role',
      status: 'warn',
      titleKo: '역할 파일 (ROLE.md)',
      titleEn: 'Role file (ROLE.md)',
      detailKo: 'ROLE.md가 없습니다 (빈 역할로 동작합니다).',
      detailEn: 'ROLE.md is missing (worker will run with an empty role prompt).',
      fixKo: 'ROLE.example.md를 ROLE.md로 복사하거나 node setup.mjs를 실행하세요.',
      fixEn: 'Copy ROLE.example.md to ROLE.md or run `node setup.mjs`.',
    });
  }

  const lockPath = path.join(kit.directory, 'watch.lock');
  if (fs.existsSync(lockPath)) {
    results.push({
      id: 'lock',
      status: 'warn',
      titleKo: '실행 잠금 (watch.lock)',
      titleEn: 'Worker lock (watch.lock)',
      detailKo: 'watch.lock 파일이 존재합니다. 이미 워커가 실행 중일 수 있습니다.',
      detailEn: 'watch.lock exists. Another worker instance may already be running.',
      fixKo: '실행 중인 워커가 없다면 watch.lock 파일을 삭제한 뒤 다시 시작하세요.',
      fixEn: 'If no worker is running, delete watch.lock before starting again.',
    });
  }

  // 3. Key & chat connection (1 read check)
  if (skipNetwork && kit.name !== 'file') {
    results.push({
      id: 'connection',
      status: 'warn',
      titleKo: '열쇠·채팅 연결 (읽기 1회)',
      titleEn: 'Key & chat connection (1 read)',
      detailKo: '--skip-network 옵션으로 연결 확인을 건너뛰었습니다.',
      detailEn: 'Skipped live connection check due to --skip-network.',
    });
  } else {
    try {
      const allRooms = await kit.adapter.listRooms();
      const roomFilter = new Set(kit.config.rooms ?? []);
      const rooms = allRooms.filter((room) => !roomFilter.size || roomFilter.has(room.id));
      if (!allRooms.length) {
        results.push({
          id: 'connection',
          status: 'warn',
          titleKo: '열쇠·채팅 연결 (읽기 1회)',
          titleEn: 'Key & chat connection (1 read)',
          detailKo: '연결은 되었지만 조회된 방이 0개입니다.',
          detailEn: 'Connected, but 0 rooms were returned.',
          fixKo: '봇이 방/채널에 초대되어 있는지, config.json의 방/채널 설정이 맞는지 확인하세요.',
          fixEn: 'Make sure the bot is invited to at least one room/channel and check your config.',
        });
      } else if (!rooms.length) {
        results.push({
          id: 'connection',
          status: 'warn',
          titleKo: '열쇠·채팅 연결 (읽기 1회)',
          titleEn: 'Key & chat connection (1 read)',
          detailKo: `방 ${allRooms.length}개를 찾았지만 config.json의 rooms 필터와 일치하는 방이 없습니다.`,
          detailEn: `Found ${allRooms.length} room(s), but none matched the \`rooms\` filter in config.json.`,
          fixKo: 'config.json의 최상위 rooms 목록을 확인하거나 비워([]) 모든 방을 감시하세요.',
          fixEn: 'Update the top-level `rooms` list in config.json or set it to `[]` to watch all rooms.',
        });
      } else {
        const read = await kit.adapter.readSince(rooms[0], undefined);
        check(read && read.cursor !== undefined, '어댑터가 기준 커서를 반환하지 않았습니다.');
        results.push({
          id: 'connection',
          status: 'pass',
          titleKo: '열쇠·채팅 연결 (읽기 1회)',
          titleEn: 'Key & chat connection (1 read)',
          detailKo: `${kit.name} 읽기 성공 (대상 방 ${rooms.length}개, 첫 방: ${rooms[0].id})`,
          detailEn: `${kit.name} read succeeded (${rooms.length} room(s), first room: ${rooms[0].id})`,
        });
      }
    } catch (error) {
      const msg = errorText(error, '채팅 서비스에 연결하지 못했습니다.');
      const advice = connectionFixAdvice(kit.name, msg);
      results.push({
        id: 'connection',
        status: 'fail',
        titleKo: '열쇠·채팅 연결 (읽기 1회)',
        titleEn: 'Key & chat connection (1 read)',
        detailKo: msg,
        detailEn: `Failed to read from ${kit.name} (${msg}).`,
        fixKo: advice.fixKo,
        fixEn: advice.fixEn,
      });
    }
  }

  // 4. AI CLI executable check
  results.push(await checkAiCli(kit.config, kit.directory, options));

  const ok = results.every((item) => item.status !== 'fail');
  return { results, ok };
}

export function formatDoctorReport({ results, ok }) {
  const lines = [
    '',
    '================================================',
    '  ai-room-worker 자가 진단 (Doctor)',
    '================================================',
  ];
  for (const item of results) {
    const badge = item.status === 'pass' ? '[PASS]' : item.status === 'warn' ? '[WARN]' : '[FAIL]';
    lines.push(`${badge} ${item.titleKo} / ${item.titleEn}`);
    lines.push(`       KO: ${item.detailKo}`);
    lines.push(`       EN: ${item.detailEn}`);
    if (item.fixKo || item.fixEn) {
      if (item.fixKo) lines.push(`       해결(KO): ${item.fixKo}`);
      if (item.fixEn) lines.push(`       Fix (EN): ${item.fixEn}`);
    }
  }
  lines.push('------------------------------------------------');
  if (ok) {
    lines.push('결과: 모든 필수 항목을 통과했습니다! 이제 start.cmd / ./start.sh / npm start 로 시작하세요.');
    lines.push('Result: All required checks passed! Start the worker with start.cmd / ./start.sh / npm start.');
  } else {
    lines.push('결과: 일부 항목에 문제가 있습니다. 위의 해결(KO) / Fix (EN) 안내를 따라 수정한 뒤 다시 실행하세요.');
    lines.push('Result: Some checks failed. Follow the Fix instructions above and rerun `node doctor.mjs`.');
  }
  lines.push('');
  return lines.join('\n');
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
    console.log('사용법 / Usage: node doctor.mjs [--config path/to/config.json] [--skip-network]');
  } else {
    const skipNetwork = rawArgs.includes('--skip-network');
    const args = rawArgs.filter((arg) => arg !== '--skip-network');
    runDoctor({ args, skipNetwork })
      .then((report) => {
        process.stdout.write(formatDoctorReport(report));
        if (!report.ok) process.exitCode = 1;
      })
      .catch((error) => {
        console.error(errorText(error, '자가 진단 실행 실패 / Doctor failed unexpectedly.'));
        process.exitCode = 1;
      });
  }
}
