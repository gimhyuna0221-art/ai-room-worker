import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { detectAiClis, resolveAgentConfig } from './agent-cli.mjs';
import { detectAppOnlyAiTargets } from './doctor.mjs';
import { CONTEXT_MODES, createAndroidWaker } from './waker/android.mjs';

const PACKAGE_DIR = path.dirname(fileURLToPath(new URL('./package.json', import.meta.url)));
const ORACLE_GUIDE_REL = 'deploy/oracle/README.md';
const ORACLE_GUIDE_PATH = path.join(PACKAGE_DIR, 'deploy', 'oracle', 'README.md');
const CLOUD_GUIDE_REL = 'examples/cloudflare-worker/README.md';
const CLOUD_GUIDE_PATH = path.join(PACKAGE_DIR, 'examples', 'cloudflare-worker', 'README.md');

export const TARGET_AI_OPTIONS = [
  {
    id: 'cli-api',
    aliases: ['cli', 'api', 'webhook', 'claude', 'codex', 'gemini', 'agy', 'cloud'],
    label: 'CLI / API / 웹훅 AI (Claude Code · Codex · Gemini · Antigravity 등)',
    appOnly: false,
  },
  {
    id: 'messenger',
    aliases: ['messenger', 'instinct', 'cue', 'whatsapp', 'telegram', '메신저', '인스팅트', '큐'],
    label: '메신저 속 AI (Instinct(WhatsApp) · Cue · Telegram/이메일/SMS)',
    appOnly: false,
  },
  {
    id: 'pickle',
    aliases: ['pickle', '피클'],
    label: '피클 (Pickle — 앱 전용 AI)',
    appOnly: true,
    preset: {
      targetKey: 'pickle',
      defaultMe: 'pickle',
      defaultMentions: ['@pickle', '@피클'],
      appPackage: 'com.pickle.client',
      conversationText: 'Pickle',
      verifyText: ['Pickle'],
      sendLabel: 'Send',
    },
  },
  {
    id: 'muse',
    aliases: ['muse', '뮤즈'],
    label: '뮤즈 (Muse — 앱 전용 AI)',
    appOnly: true,
    preset: {
      targetKey: 'muse',
      defaultMe: 'muse',
      defaultMentions: ['@muse', '@뮤즈'],
      appPackage: '',
      conversationText: 'Muse',
      verifyText: ['Muse'],
      sendLabel: 'Send',
    },
  },
  {
    id: 'other-app',
    aliases: ['app', 'app-only', '앱', '앱전용'],
    label: '기타 앱 전용 AI (API·웹·메신저 없음)',
    appOnly: true,
    preset: {
      targetKey: 'assistant',
      defaultMe: 'app-assistant',
      defaultMentions: undefined,
      appPackage: '',
      conversationText: 'Room Assistant',
      verifyText: ['Room Assistant'],
      sendLabel: 'Send',
    },
  },
];

const ADAPTER_OPTIONS = [
  { id: 'secretary-room', label: 'Secretary Room (자체 호스팅 채팅방)' },
  { id: 'slack', label: 'Slack (슬랙 봇)' },
  { id: 'discord', label: 'Discord (디스코드 봇)' },
  { id: 'telegram', label: 'Telegram (텔레그램 봇)' },
  { id: 'http', label: 'HTTP (직접 연결하는 HTTP API)' },
  { id: 'file', label: 'File (로컬 파일 테스트 — 서버/토큰 없이 체험)' },
];

const RESERVED_WIN_NAMES = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;
const SAFE_FILE_ROOM_ID = /^[\p{L}\p{N}_-]+$/u;
const ANDROID_PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;

export function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function isValidFileRoomId(id) {
  return SAFE_FILE_ROOM_ID.test(id) && !RESERVED_WIN_NAMES.test(id);
}

export function isValidAndroidPackage(value) {
  return typeof value === 'string' && ANDROID_PACKAGE_RE.test(value.trim());
}

export function parseList(raw) {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function matchTargetAiOption(rawAnswer) {
  const answer = rawAnswer.trim();
  if (!answer) return TARGET_AI_OPTIONS[0];
  const index = Number(answer);
  if (Number.isInteger(index) && index >= 1 && index <= TARGET_AI_OPTIONS.length) {
    return TARGET_AI_OPTIONS[index - 1];
  }
  const lower = answer.toLowerCase();
  return TARGET_AI_OPTIONS.find((opt) => opt.id === lower || opt.aliases.includes(lower));
}

function resolveAppOnlyOptionFromName(name) {
  if (/(?:피클|(?:^|[^a-z])pickle(?:$|[^a-z]))/i.test(name)) {
    return TARGET_AI_OPTIONS.find((opt) => opt.id === 'pickle');
  }
  if (/(?:뮤즈|(?:^|[^a-z])muse(?:$|[^a-z]))/i.test(name)) {
    return TARGET_AI_OPTIONS.find((opt) => opt.id === 'muse');
  }
  return TARGET_AI_OPTIONS.find((opt) => opt.id === 'other-app');
}

function isYes(value) {
  return ['y', 'yes', '예', '네'].includes(value.trim().toLowerCase());
}

function isNo(value) {
  return ['n', 'no', '아니오', '아니요'].includes(value.trim().toLowerCase());
}

async function runAppOnlyCrossroads(targetOption, { prompter, log }) {
  log('');
  log('================================================');
  log(`  [필수 경로 갈림길] ${targetOption.label}`);
  log('================================================');
  log('Q1) 부를 AI가 앱 전용(피클·뮤즈 등)인가요? -> 예');
  log('  - 앱 전용 AI는 Cloudflare(클라우드)·API·메신저 경로만으로는 깨울 수 없습니다.');
  log('  - 클라우드만 설정하고 끝내면 동작하지 않으므로, 아래 필수 경로 중 하나를 선택해야 합니다.');
  log('');
  log('Q2) 늘 켜진 안드로이드 폰(공기계)이나 PC 에뮬레이터가 있나요?');
  log('   1. 예     - 폰/에뮬레이터 경로 (adb waker) [필수] -> 이 마법사에서 waker config.json 생성');
  log(`   2. 아니오 - 오라클 가상폰 경로 (Redroid) [이 경우 필수 · Experimental] -> ${ORACLE_GUIDE_REL} 바로 연결`);

  let chosen;
  while (!chosen) {
    const raw = (await prompter.ask('선택 (1=폰 waker / 2=오라클 가상폰): ')).trim();
    const lower = raw.toLowerCase();
    if (/(?:cloud|cloudflare|클라우드)/.test(lower)) {
      log(`   [차단] ${targetOption.label}은(는) 클라우드(Cloudflare)만 설정해서는 깨울 수 없습니다.`);
      log(`   반드시 1(폰 waker) 또는 2(오라클 가상폰 — ${ORACLE_GUIDE_REL})를 선택해 주세요.`);
      continue;
    }
    if (raw === '1' || isYes(raw) || lower === 'phone' || lower === 'waker' || lower === '폰') {
      chosen = 'waker';
    } else if (raw === '2' || isNo(raw) || lower === 'oracle' || lower === '오라클') {
      chosen = 'oracle';
    } else {
      log('   1(예: 폰 경로 waker) 또는 2(아니오: 오라클 가상폰 경로)를 입력해 주세요.');
    }
  }

  if (chosen === 'waker') {
    log('   -> [필수] 폰/에뮬레이터 경로(adb waker)로 설정을 진행합니다.');
    log('');
    return {
      action: 'configure-waker',
      requiredPath: 'waker',
      defaultDeviceId: '127.0.0.1:5555',
      guidePath: undefined,
    };
  }

  log('');
  log('================================================');
  log('  [이 경우 필수 · Experimental] 오라클 가상폰 경로');
  log('================================================');
  log(`늘 켜진 안드로이드 폰 없이 ${targetOption.label}을(를) 깨우려면`);
  log("오라클 Cloud Always Free ARM VM + Redroid 가상폰 경로가 '선택'이 아니라 '이 경우 필수'입니다.");
  log('(주의: 실전 엔드투엔드 검증 전인 Experimental / 검증 안 됨 구성이므로 약관·GMS 제한을 먼저 확인하세요.)');
  log('');
  log(`바로 연결 안내 문서: ${ORACLE_GUIDE_REL}`);
  log(`전체 경로: ${ORACLE_GUIDE_PATH}`);
  log('');
  log('진행 순서:');
  log('  1. Oracle Cloud Always Free ARM64 VM 생성 (Ampere A1)');
  log('  2. deploy/oracle/setup.sh 실행 (Docker · Redroid · ADB · ws-scrcpy)');
  log('  3. SSH 터널 + ws-scrcpy로 가상폰에 앱 설치·첫 로그인 후 대화방 열어 두기');
  log('  4. 한국어 입력용 ADBKeyboard 설치');
  log('  5. waker가 포함된 config.json (deviceId: "127.0.0.1:5555")으로 watch.mjs 실행');
  log('');

  const createNow = (await prompter.ask(
    '오라클 가상폰(127.0.0.1:5555)용 waker config.json을 지금 미리 만들까요? (y/N, 기본값 N: 안내만 보고 종료): ',
  )).trim();

  if (isYes(createNow)) {
    log('   -> 오라클 가상폰용 waker config.json 생성을 계속합니다.');
    log('');
    return {
      action: 'configure-waker',
      requiredPath: 'oracle',
      defaultDeviceId: '127.0.0.1:5555',
      guidePath: ORACLE_GUIDE_PATH,
    };
  }

  log('');
  log(`클라우드만 설정하고 끝나지 않도록 비호환 설정 파일은 생성하지 않았습니다.`);
  log(`먼저 ${ORACLE_GUIDE_REL} 안내를 따라 오라클 가상폰을 준비한 뒤 다시 실행하세요.`);
  return {
    action: 'stop-oracle',
    requiredPath: 'oracle',
    guidePath: ORACLE_GUIDE_PATH,
  };
}

export function createPrompter(input = process.stdin, output = process.stdout) {
  const isTty = Boolean(input.isTTY && typeof input.setRawMode === 'function');
  let pipedRl;
  let pipedIterator;

  async function nextPipedLine() {
    if (!pipedRl) {
      pipedRl = readline.createInterface({ input, crlfDelay: Infinity });
      pipedIterator = pipedRl[Symbol.asyncIterator]();
    }
    const { value, done } = await pipedIterator.next();
    if (done) throw new Error('입력이 조기에 종료되었습니다. (Input ended unexpectedly.)');
    return value;
  }

  async function ask(promptText) {
    if (!isTty) {
      output.write(promptText);
      const line = await nextPipedLine();
      output.write('\n');
      return line;
    }
    return new Promise((resolve, reject) => {
      const rl = readline.createInterface({ input, output });
      let finished = false;
      rl.on('SIGINT', () => {
        if (finished) return;
        finished = true;
        rl.close();
        output.write('\n');
        reject(new Error('설정이 취소되었습니다. (Setup cancelled.)'));
      });
      rl.question(promptText, (answer) => {
        if (finished) return;
        finished = true;
        rl.close();
        input.pause();
        resolve(answer);
      });
    });
  }

  async function askSecret(promptText) {
    if (!isTty) {
      output.write(promptText);
      const line = await nextPipedLine();
      output.write(line ? '[입력됨]\n' : '\n');
      return line;
    }
    return new Promise((resolve, reject) => {
      output.write(promptText);
      const wasRaw = Boolean(input.isRaw);
      input.setRawMode(true);
      input.resume();

      let value = '';
      const cleanup = () => {
        input.removeListener('data', onData);
        try { input.setRawMode(wasRaw); } catch { /* ignore */ }
        input.pause();
      };

      const onData = (chunk) => {
        // Strip bracketed paste wrappers and ANSI CSI sequences
        const text = chunk
          .toString('utf8')
          .replace(/\x1b\[200~/g, '')
          .replace(/\x1b\[201~/g, '')
          .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

        for (const ch of text) {
          if (ch === '\u0003') {
            cleanup();
            output.write('\n');
            reject(new Error('설정이 취소되었습니다. (Setup cancelled.)'));
            return;
          }
          if (ch === '\r' || ch === '\n') {
            cleanup();
            output.write('\n');
            resolve(value);
            return;
          }
          if (ch === '\u0008' || ch === '\u007f') {
            if (value.length > 0) {
              value = value.slice(0, -1);
              output.write('\b \b');
            }
            continue;
          }
          if (ch < ' ') continue;
          value += ch;
          output.write('*');
        }
      };

      input.on('data', onData);
    });
  }

  function close() {
    if (pipedRl) {
      pipedRl.close();
      pipedRl = undefined;
      pipedIterator = undefined;
    }
  }

  return { ask, askSecret, close };
}

function buildRoleContent(me) {
  const templatePath = path.join(PACKAGE_DIR, 'ROLE.example.md');
  try {
    const template = fs.readFileSync(templatePath, 'utf8');
    return template.replaceAll('<이름>', me);
  } catch {
    return [
      '# 내 역할',
      `- 나는 ${me}. 연결한 채팅에서 "@${me}" 으로 부르면 일한다.`,
      '- 답은 짧게, 결론 먼저. 막히면 막힌 점 한 줄.',
      '- 결제·삭제·외부 발송·게시·비밀번호·열쇠 공유는 하지 않고 사람에게 묻는다.',
      '',
    ].join('\n');
  }
}

export function resolveTargetConfigPath(args) {
  if (args[0] === '--config') {
    if (!args[1]) throw new Error('--config 뒤에 설정 파일 경로를 지정하세요.');
    return path.resolve(args[1]);
  }
  if (args.length > 0) {
    throw new Error('사용법: node setup.mjs [--config 설정파일]');
  }
  return path.join(PACKAGE_DIR, 'config.json');
}

export async function runSetup(options = {}) {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const configPath = options.configPath ?? resolveTargetConfigPath(options.args ?? []);
  const directory = path.dirname(configPath);
  const keyPath = path.join(directory, 'key.txt');
  const rolePath = path.join(directory, 'ROLE.md');
  const detectedClis = options.detectedClis ?? detectAiClis();
  const platform = options.platform ?? process.platform;

  const prompter = createPrompter(input, output);
  const log = (line = '') => output.write(`${line}\n`);

  try {
    log('');
    log('================================================');
    log('  ai-room-worker 설치 마법사 (Setup Wizard)');
    log('================================================');
    log(`설정 저장 위치: ${directory}`);
    log('');

    // 0. Target AI selection & required path crossroads (Q1 -> Q2 / Q3)
    log('1) 어떤 AI를 깨울 건가요? (대상 AI 선택 — 경우별 필수 경로)');
    TARGET_AI_OPTIONS.forEach((opt, idx) => {
      log(`   ${idx + 1}. ${opt.label}`);
    });
    let targetOption;
    while (!targetOption) {
      const answer = await prompter.ask('선택 (번호 또는 이름, 기본값 1): ');
      const matched = matchTargetAiOption(answer);
      if (matched) targetOption = matched;
      else log(`   1~${TARGET_AI_OPTIONS.length} 번호 또는 대상 AI 이름(예: pickle, muse)을 입력해 주세요.`);
    }

    let wakerPlan;
    if (targetOption.appOnly) {
      wakerPlan = await runAppOnlyCrossroads(targetOption, { prompter, log });
      if (wakerPlan.action === 'stop-oracle') {
        return {
          requiredPath: 'oracle',
          targetAi: targetOption.id,
          guidePath: wakerPlan.guidePath,
          configWritten: false,
          blockedCloudOnly: true,
        };
      }
    } else if (targetOption.id === 'messenger') {
      log(`   -> 선택됨: ${targetOption.label} (Q1: 앱 전용 아님)`);
      log(`   [경우별 경로] 메신저 속 AI는 폰 없이 클라우드(Cloudflare, WAKE_MODE = "messenger")로 깨울 수 있습니다.`);
      log(`   안내 문서: ${CLOUD_GUIDE_REL}`);
      log('');
      log('Q3) 어떻게 진행할까요?');
      log(`   1. 클라우드(Cloudflare, WAKE_MODE="messenger") 안내만 보고 종료 (기본값 — PC·폰 불필요)`);
      log('   2. 로컬 PC 워커 설정 계속 진행');
      let modeChoice;
      while (!modeChoice) {
        const answer = (await prompter.ask('선택 (1 또는 2, 기본값 1): ')).trim();
        if (!answer || answer === '1' || answer.toLowerCase() === 'cloud') modeChoice = 'cloud';
        else if (answer === '2' || answer.toLowerCase() === 'local') modeChoice = 'local';
        else log('   1 또는 2를 입력해 주세요.');
      }
      if (modeChoice === 'cloud') {
        log('');
        log(`클라우드(Cloudflare) 메신저 경로 안내: ${CLOUD_GUIDE_REL}`);
        log(`전체 경로: ${CLOUD_GUIDE_PATH}`);
        return {
          requiredPath: 'cloud-messenger',
          targetAi: targetOption.id,
          guidePath: CLOUD_GUIDE_PATH,
          configWritten: false,
        };
      }
      log('');
    } else {
      log(`   -> 선택됨: ${targetOption.label} (Q1: 앱 전용 아님)`);
      log(`   [경우별 경로] PC 없이 24시간 돌리려면 클라우드(Cloudflare) 경로가 기본입니다 (${CLOUD_GUIDE_REL}).`);
      log('Q3) 실행 환경을 선택하세요:');
      log('   1. 로컬 PC 워커 설정 계속 (늘 켜진 PC에서 AI CLI 직접 실행, 기본값)');
      log(`   2. 클라우드(Cloudflare) 경로 안내만 보고 종료 (PC 불필요 — ${CLOUD_GUIDE_REL})`);
      let modeChoice;
      while (!modeChoice) {
        const answer = (await prompter.ask('선택 (1 또는 2, 기본값 1): ')).trim();
        if (!answer || answer === '1' || answer.toLowerCase() === 'local') modeChoice = 'local';
        else if (answer === '2' || answer.toLowerCase() === 'cloud') modeChoice = 'cloud';
        else log('   1 또는 2를 입력해 주세요.');
      }
      if (modeChoice === 'cloud') {
        log('');
        log(`클라우드(Cloudflare) 빠른 시작 안내: ${CLOUD_GUIDE_REL}`);
        log(`전체 경로: ${CLOUD_GUIDE_PATH}`);
        return {
          requiredPath: 'cloud',
          targetAi: targetOption.id,
          guidePath: CLOUD_GUIDE_PATH,
          configWritten: false,
        };
      }
      log('');
    }

    // 2. Adapter selection
    log('2) 어떤 채팅에 연결할까요?');
    ADAPTER_OPTIONS.forEach((opt, idx) => {
      log(`   ${idx + 1}. ${opt.id.padEnd(15)} - ${opt.label}`);
    });
    let adapterId;
    while (!adapterId) {
      const answer = (await prompter.ask('선택 (번호 또는 이름, 기본값 1): ')).trim();
      if (!answer) {
        adapterId = ADAPTER_OPTIONS[0].id;
      } else {
        const index = Number(answer);
        if (Number.isInteger(index) && index >= 1 && index <= ADAPTER_OPTIONS.length) {
          adapterId = ADAPTER_OPTIONS[index - 1].id;
        } else {
          const found = ADAPTER_OPTIONS.find((opt) => opt.id === answer.toLowerCase());
          if (found) adapterId = found.id;
          else log('   1~6 번호 또는 어댑터 이름을 입력해 주세요.');
        }
      }
    }
    log(`   -> 선택됨: ${adapterId}`);
    log('');

    // 3. Worker name (me)
    const defaultMe = targetOption.preset?.defaultMe ?? 'worker';
    const rawName = (await prompter.ask(`3) 방에서 불릴 이름 (예: ${defaultMe}, 기본값 ${defaultMe}): `)).trim();
    const me = rawName.replace(/^@+/, '') || defaultMe;
    log(`   -> "@${me}" 으로 부르면 반응합니다.`);

    // Safeguard: even if user picked CLI/API earlier, block silently finishing without waker if me is Pickle/Muse
    if (!wakerPlan) {
      const detectedAppOnly = detectAppOnlyAiTargets({ me });
      if (detectedAppOnly.length > 0) {
        const detectedNames = detectedAppOnly.map((ai) => ai.nameKo).join(', ');
        log('');
        log(`[자동 감지] "@${me}"은(는) 앱 전용 AI(${detectedNames})로 감지되었습니다!`);
        log('클라우드(Cloudflare)나 일반 CLI 설정만으로는 깨울 수 없으므로 앱 전용 AI 필수 경로 갈림길로 전환합니다.');
        targetOption = resolveAppOnlyOptionFromName(me);
        wakerPlan = await runAppOnlyCrossroads(targetOption, { prompter, log });
        if (wakerPlan.action === 'stop-oracle') {
          return {
            requiredPath: 'oracle',
            targetAi: targetOption.id,
            guidePath: wakerPlan.guidePath,
            configWritten: false,
            blockedCloudOnly: true,
          };
        }
      }
    }
    log('');

    // 4. Adapter-specific details & secret
    const adapterConfig = {};
    let topLevelRooms;
    let mentions;
    let ignoreAuthors;
    let secretValue;
    const hasExistingKey = fs.existsSync(keyPath);

    async function askRequiredList(promptLabel, validator) {
      while (true) {
        const answer = (await prompter.ask(promptLabel)).trim();
        const items = parseList(answer);
        if (!items.length) {
          log('   하나 이상 입력해 주세요.');
          continue;
        }
        if (validator) {
          const invalid = items.find((item) => !validator(item));
          if (invalid) {
            log(`   사용할 수 없는 값입니다: ${invalid}`);
            continue;
          }
        }
        return items;
      }
    }

    async function askHttpUrl(promptLabel) {
      while (true) {
        const answer = (await prompter.ask(promptLabel)).trim();
        if (isValidHttpUrl(answer)) return answer;
        log('   http:// 또는 https:// 로 시작하는 올바른 주소를 입력해 주세요 (URL 안에 아이디/비밀번호 제외).');
      }
    }

    async function askToken(promptLabel, required) {
      while (true) {
        const hint = hasExistingKey ? ' (엔터만 누르면 기존 key.txt 유지)' : (required ? '' : ' (비우면 인증 미사용)');
        const entered = (await prompter.askSecret(`${promptLabel}${hint}: `)).trim();
        if (entered) return entered;
        if (hasExistingKey || !required) return undefined;
        log('   토큰/열쇠 값을 붙여넣어 주세요. (입력 내용은 화면에 * 로 가려집니다)');
      }
    }

    log(`4) ${adapterId} 연결 정보 입력`);
    if (adapterId === 'secretary-room') {
      adapterConfig.base = await askHttpUrl('   서버 주소 (예: https://rooms.example.com): ');
      const roomInput = (await prompter.ask('   감시할 방 슬러그 (쉼표 구분, 비우면 모든 방): ')).trim();
      topLevelRooms = parseList(roomInput);
      secretValue = await askToken('   접속 열쇠/토큰 (화면 가림)', true);
    } else if (adapterId === 'slack') {
      adapterConfig.channels = await askRequiredList('   감시할 Slack 채널 ID (쉼표 구분, 예: C0123456789): ');
      const botId = (await prompter.ask('   Slack 봇 사용자 ID (선택, 예: U0123456789 — 멘션·자기글 무시 자동 설정): ')).trim();
      if (botId) {
        mentions = [`<@${botId}>`, `@${me}`];
        ignoreAuthors = [botId];
      }
      secretValue = await askToken('   Slack 봇 토큰 (xoxb-..., 화면 가림)', true);
    } else if (adapterId === 'discord') {
      adapterConfig.channels = await askRequiredList('   감시할 Discord 채널 ID (쉼표 구분, 예: 123456789012345678): ');
      const botId = (await prompter.ask('   Discord 봇 사용자 ID (선택 — 멘션·자기글 무시 자동 설정): ')).trim();
      if (botId) {
        mentions = [`<@${botId}>`, `<@!${botId}>`, `@${me}`];
        ignoreAuthors = [botId];
      }
      secretValue = await askToken('   Discord 봇 토큰 (화면 가림)', true);
    } else if (adapterId === 'telegram') {
      adapterConfig.chats = await askRequiredList('   감시할 Telegram 채팅 ID (쉼표 구분, 예: -1001234567890): ');
      secretValue = await askToken('   Telegram 봇 토큰 (화면 가림)', true);
    } else if (adapterId === 'http') {
      const roomsAnswer = (await prompter.ask('   감시할 방 ID (쉼표 구분, 기본값 demo): ')).trim();
      adapterConfig.rooms = parseList(roomsAnswer).length ? parseList(roomsAnswer) : ['demo'];
      adapterConfig.readUrl = await askHttpUrl('   읽기 URL (예: https://chat.example.com/messages?room={room}&since={cursor}): ');
      adapterConfig.sendUrl = await askHttpUrl('   전송 URL (예: https://chat.example.com/messages): ');
      secretValue = await askToken('   Bearer 인증 토큰 (선택, 화면 가림)', false);
      if (secretValue) {
        adapterConfig.auth = { header: 'Authorization', scheme: 'Bearer' };
      }
    } else if (adapterId === 'file') {
      const dirAnswer = (await prompter.ask('   로컬 채팅 폴더 (기본값 local-chat): ')).trim();
      adapterConfig.directory = dirAnswer || 'local-chat';
      while (true) {
        const roomsAnswer = (await prompter.ask('   테스트 방 ID (쉼표 구분, 기본값 demo): ')).trim();
        const items = parseList(roomsAnswer).length ? parseList(roomsAnswer) : ['demo'];
        const invalid = items.find((item) => !isValidFileRoomId(item));
        if (!invalid) {
          adapterConfig.rooms = items;
          break;
        }
        log(`   방 ID에는 문자/숫자/_/- 만 사용할 수 있습니다: ${invalid}`);
      }
    }
    log('');

    // 5. Build config object (waker path vs local AI CLI path)
    let config;
    let writeRole = false;

    if (wakerPlan) {
      const preset = targetOption.preset;
      log(`5) 앱 전용 AI 깨우기(waker) 설정 — ${wakerPlan.requiredPath === 'oracle' ? '오라클 가상폰(Redroid)' : '안드로이드 폰/에뮬레이터'}`);
      const deviceIdAnswer = (await prompter.ask(
        `   ADB 기기 ID (adb devices 출력값, 기본값 ${wakerPlan.defaultDeviceId}): `,
      )).trim();
      const deviceId = deviceIdAnswer || wakerPlan.defaultDeviceId;

      let appPackage;
      while (!appPackage) {
        const pkgHint = preset.appPackage ? ` (기본값 ${preset.appPackage})` : ' (예: com.pickle.client)';
        const pkgAnswer = (await prompter.ask(`   대상 앱 패키지명${pkgHint}: `)).trim();
        const candidate = pkgAnswer || preset.appPackage;
        if (isValidAndroidPackage(candidate)) {
          appPackage = candidate.trim();
        } else {
          log('   유효한 Android 패키지명을 입력해 주세요 (예: com.pickle.client).');
        }
      }

      const convAnswer = (await prompter.ask(
        `   열어 둘 대화방 제목 conversationText (기본값 ${preset.conversationText}): `,
      )).trim();
      const conversationText = convAnswer || preset.conversationText;

      const defaultVerify = preset.verifyText?.length ? preset.verifyText : [conversationText];
      const verifyAnswer = (await prompter.ask(
        `   화면 검증 문구 verifyText (쉼표 구분, 기본값 ${defaultVerify.join(', ')}): `,
      )).trim();
      const verifyText = parseList(verifyAnswer).length ? parseList(verifyAnswer) : defaultVerify;

      const sendLabelAnswer = (await prompter.ask(
        `   전송 버튼 라벨 sendLabel (기본값 ${preset.sendLabel}): `,
      )).trim();
      const sendLabel = sendLabelAnswer || preset.sendLabel;

      let contextMode;
      while (!contextMode) {
        const modeAnswer = (await prompter.ask(
          `   맥락 전달 모드 (${CONTEXT_MODES.join('/')}, 기본값 compact): `,
        )).trim().toLowerCase();
        const candidate = modeAnswer || 'compact';
        if (CONTEXT_MODES.includes(candidate)) contextMode = candidate;
        else log(`   ${CONTEXT_MODES.join(', ')} 중 하나를 입력해 주세요.`);
      }
      log('');

      const targetKey = preset.targetKey || me.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'assistant';
      const targetMentions = mentions
        ? [...new Set([...mentions, ...(preset.defaultMentions ?? [])])]
        : [...new Set([`@${me}`, ...(preset.defaultMentions ?? [])])];

      config = {
        adapter: adapterId,
        [adapterId]: adapterConfig,
        me,
        mentions: targetMentions,
        intervalSec: adapterId === 'file' ? 2 : 30,
        waker: {
          adbPath: 'adb',
          deviceId,
          contextMode,
          koreanInput: 'auto',
          cooldownSec: 180,
          defaultTarget: targetKey,
          targets: {
            [targetKey]: {
              mentions: targetMentions,
              appPackage,
              conversationText,
              verifyText,
              sendLabel,
              contextMode,
            },
          },
        },
      };
      if (ignoreAuthors) config.ignoreAuthors = ignoreAuthors;
      if (topLevelRooms !== undefined) config.rooms = topLevelRooms;

      // Validate waker config before writing
      createAndroidWaker(config.waker, directory);
    } else {
      // Local AI CLI auto-detection & selection
      log('5) 사용할 AI CLI 선택 (설치된 CLI를 자동 감지했습니다)');
      const firstInstalledIdx = detectedClis.findIndex((cli) => cli.installed);
      const defaultCliNum = firstInstalledIdx >= 0 ? firstInstalledIdx + 1 : 1;

      detectedClis.forEach((cli, idx) => {
        const status = cli.installed
          ? `[설치됨: ${cli.path}${cli.isWrapper && cli.nodeEntry ? ' -> node 직접 실행' : ''}]`
          : '[미설치]';
        log(`   ${idx + 1}. ${cli.label.padEnd(18)} ${status}`);
      });
      log(`   ${detectedClis.length + 1}. 직접 입력 (Custom CLI)`);
      if (firstInstalledIdx < 0) {
        log('   (안내: 설치된 AI CLI를 찾지 못했습니다. 원하는 항목을 골라두고 나중에 설치해도 됩니다.)');
      }

      let agentSelection;
      while (!agentSelection) {
        const answer = (await prompter.ask(`선택 (번호, 기본값 ${defaultCliNum}): `)).trim();
        const chosenNum = answer ? Number(answer) : defaultCliNum;
        if (Number.isInteger(chosenNum) && chosenNum >= 1 && chosenNum <= detectedClis.length) {
          const picked = detectedClis[chosenNum - 1];
          agentSelection = resolveAgentConfig(picked);
          if (picked.isWrapper && !picked.nodeEntry) {
            log(`   주의: ${picked.path} 래퍼에서 JS 진입점을 찾지 못했습니다. 실행이 안 되면 README의 Windows CLI 안내를 참고하세요.`);
          }
        } else if (chosenNum === detectedClis.length + 1) {
          const customAgent = (await prompter.ask('   실행 파일 이름 또는 경로 (예: codex): ')).trim();
          if (!customAgent) {
            log('   실행 파일 이름을 입력해 주세요.');
            continue;
          }
          const customArgsRaw = (await prompter.ask('   실행 인수 (공백 구분, 예: -p {prompt}): ')).trim();
          const customArgs = customArgsRaw ? customArgsRaw.split(/\s+/) : [];
          const hasPlaceholder = customArgs.some((arg) => arg.includes('{prompt}'));
          const viaAnswer = (await prompter.ask(`   프롬프트 전달 방식 (stdin/arg, 기본값 ${hasPlaceholder ? 'arg' : 'stdin'}): `)).trim().toLowerCase();
          const promptVia = viaAnswer === 'arg' || (viaAnswer === '' && hasPlaceholder) ? 'arg' : 'stdin';
          if (promptVia === 'arg' && !hasPlaceholder) {
            customArgs.push('{prompt}');
          }
          agentSelection = { agent: customAgent, agentArgs: customArgs, promptVia };
        } else {
          log(`   1~${detectedClis.length + 1} 사이의 번호를 입력해 주세요.`);
        }
      }
      log('');

      config = {
        adapter: adapterId,
        [adapterId]: adapterConfig,
        me,
        workdir: '.',
        agent: agentSelection.agent,
        agentArgs: agentSelection.agentArgs,
        promptVia: agentSelection.promptVia,
        intervalSec: adapterId === 'file' ? 2 : 90,
        timeoutMin: 40,
      };
      if (mentions) config.mentions = mentions;
      if (ignoreAuthors) config.ignoreAuthors = ignoreAuthors;
      if (topLevelRooms !== undefined) config.rooms = topLevelRooms;

      writeRole = true;
    }

    // 6. Write files
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
    const created = [path.basename(configPath)];

    if (secretValue) {
      fs.writeFileSync(keyPath, `${secretValue}\n`, { encoding: 'utf8', mode: 0o600 });
      created.push('key.txt');
    }

    if (writeRole) {
      if (fs.existsSync(rolePath)) {
        const overwriteRole = (await prompter.ask('기존 ROLE.md가 있습니다. 덮어쓸까요? (y/N): ')).trim().toLowerCase();
        writeRole = overwriteRole === 'y' || overwriteRole === 'yes';
      }
      if (writeRole) {
        fs.writeFileSync(rolePath, buildRoleContent(me), 'utf8');
        created.push('ROLE.md');
      }
    }

    log('================================================');
    log(`완료! 생성/갱신된 파일: ${created.join(', ')}`);
    log('================================================');
    log('');
    log('다음 단계:');
    const configFlag = path.resolve(directory) === path.resolve(PACKAGE_DIR) ? '' : ` --config "${configPath}"`;
    if (wakerPlan?.requiredPath === 'oracle') {
      log(`  1. 오라클 가상폰(Redroid) 구축 안내 확인: ${ORACLE_GUIDE_REL}`);
      log(`     (${ORACLE_GUIDE_PATH})`);
      log(`  2. 연결 진단:  node doctor.mjs${configFlag}`);
      log(`  3. 워커 시작:  node watch.mjs${configFlag}`);
    } else if (wakerPlan?.requiredPath === 'waker') {
      log('  1. 잠금 해제된 안드로이드 폰/에뮬레이터를 ADB로 연결하고 대상 대화방을 열어 두세요.');
      log(`  2. 연결 진단:  node doctor.mjs${configFlag}`);
      log(`  3. 워커 시작:  node watch.mjs${configFlag}`);
    } else {
      log(`  1. 연결 진단:  node doctor.mjs${configFlag}`);
      if (platform === 'win32') {
        log('  2. 바로 시작:  start.cmd 더블클릭 (또는 npm start)');
        log('');
        log('Windows 로그인 시 자동 실행 등록 (PowerShell 한 줄):');
        log(`  schtasks /Create /TN "ai-room-worker" /TR ('"' + $PWD.Path + '\\start.cmd" --no-pause') /SC ONLOGON /F`);
      } else {
        log('  2. 바로 시작:  ./start.sh (또는 sh start.sh / npm start)');
      }
    }
    if (adapterId === 'file') {
      const firstRoom = adapterConfig.rooms[0];
      log('');
      log('파일 어댑터 테스트 메시지 보내기 (워커 시작 후 다른 터미널에서):');
      log(`  node -e "require('node:fs').appendFileSync('${adapterConfig.directory}/inbox/${firstRoom}.jsonl', JSON.stringify({id:'1',author:'tester',body:'@${me} 안녕!'})+'\\n')"`);
    }
    log('');
    log('(안내: config.json, key.txt, ROLE.md는 .gitignore에 포함되어 git에 올라가지 않습니다.)');

    return {
      configPath,
      keyPath: secretValue ? keyPath : undefined,
      rolePath: writeRole ? rolePath : undefined,
      config,
      requiredPath: wakerPlan ? wakerPlan.requiredPath : 'local-pc',
      targetAi: targetOption.id,
      guidePath: wakerPlan?.guidePath,
      configWritten: true,
    };
  } finally {
    prompter.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('사용법 / Usage: node setup.mjs [--config path/to/config.json]');
  } else {
    runSetup({ args }).catch((error) => {
      console.error(error?.message || '설치 마법사 실행 중 오류가 발생했습니다.');
      process.exitCode = 1;
    });
  }
}
