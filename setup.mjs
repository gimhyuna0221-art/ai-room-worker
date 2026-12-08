import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { detectAiClis, resolveAgentConfig } from './agent-cli.mjs';

const PACKAGE_DIR = path.dirname(fileURLToPath(new URL('./package.json', import.meta.url)));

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

export function parseList(raw) {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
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

    // 1. Adapter selection
    log('1) 어떤 채팅에 연결할까요?');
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

    // 2. Worker name (me)
    const rawName = (await prompter.ask('2) 방에서 불릴 이름 (예: worker, 기본값 worker): ')).trim();
    const me = rawName.replace(/^@+/, '') || 'worker';
    log(`   -> "@${me}" 으로 부르면 반응합니다.`);
    log('');

    // 3. Adapter-specific details & secret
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

    log(`3) ${adapterId} 연결 정보 입력`);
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

    // 4. AI CLI auto-detection & selection
    log('4) 사용할 AI CLI 선택 (설치된 CLI를 자동 감지했습니다)');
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

    // 5. Build config object
    const config = {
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

    // 6. Write files
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
    const created = [path.basename(configPath)];

    if (secretValue) {
      fs.writeFileSync(keyPath, `${secretValue}\n`, { encoding: 'utf8', mode: 0o600 });
      created.push('key.txt');
    }

    let writeRole = true;
    if (fs.existsSync(rolePath)) {
      const overwriteRole = (await prompter.ask('기존 ROLE.md가 있습니다. 덮어쓸까요? (y/N): ')).trim().toLowerCase();
      writeRole = overwriteRole === 'y' || overwriteRole === 'yes';
    }
    if (writeRole) {
      fs.writeFileSync(rolePath, buildRoleContent(me), 'utf8');
      created.push('ROLE.md');
    }

    log('================================================');
    log(`완료! 생성/갱신된 파일: ${created.join(', ')}`);
    log('================================================');
    log('');
    log('다음 단계:');
    const configFlag = path.resolve(directory) === path.resolve(PACKAGE_DIR) ? '' : ` --config "${configPath}"`;
    log(`  1. 연결 진단:  node doctor.mjs${configFlag}`);
    if (platform === 'win32') {
      log('  2. 바로 시작:  start.cmd 더블클릭 (또는 npm start)');
      log('');
      log('Windows 로그인 시 자동 실행 등록 (PowerShell 한 줄):');
      log(`  schtasks /Create /TN "ai-room-worker" /TR ('"' + $PWD.Path + '\\start.cmd" --no-pause') /SC ONLOGON /F`);
    } else {
      log('  2. 바로 시작:  ./start.sh (또는 sh start.sh / npm start)');
    }
    if (adapterId === 'file') {
      const firstRoom = adapterConfig.rooms[0];
      log('');
      log('파일 어댑터 테스트 메시지 보내기 (워커 시작 후 다른 터미널에서):');
      log(`  node -e "require('node:fs').appendFileSync('${adapterConfig.directory}/inbox/${firstRoom}.jsonl', JSON.stringify({id:'1',author:'tester',body:'@${me} 안녕!'})+'\\n')"`);
    }
    log('');
    log('(안내: config.json, key.txt, ROLE.md는 .gitignore에 포함되어 git에 올라가지 않습니다.)');

    return { configPath, keyPath: secretValue ? keyPath : undefined, rolePath: writeRole ? rolePath : undefined, config };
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
