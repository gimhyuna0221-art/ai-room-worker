import fs from 'node:fs';
import path from 'node:path';

export const AI_CLI_PRESETS = [
  {
    id: 'codex',
    label: 'Codex',
    agent: 'codex',
    agentArgs: ['exec', '-C', '{workdir}', '-s', 'workspace-write', '-'],
    promptVia: 'stdin',
    installKo: 'npm install -g @openai/codex 후 codex login 실행',
    installEn: 'Run `npm install -g @openai/codex` and sign in with `codex login`',
  },
  {
    id: 'claude',
    label: 'Claude Code',
    agent: 'claude',
    agentArgs: ['-p'],
    promptVia: 'stdin',
    installKo: 'Claude Code를 설치하고 claude 명령으로 로그인',
    installEn: 'Install Claude Code and sign in via `claude`',
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    agent: 'gemini',
    agentArgs: ['-p', '{prompt}'],
    promptVia: 'arg',
    installKo: 'npm install -g @google/gemini-cli 후 gemini 명령으로 로그인',
    installEn: 'Run `npm install -g @google/gemini-cli` and sign in via `gemini`',
  },
  {
    id: 'agy',
    label: 'Antigravity (agy)',
    agent: 'agy',
    agentArgs: ['-p', '{prompt}', '--mode', 'accept-edits'],
    promptVia: 'arg',
    installKo: 'Antigravity CLI(agy)를 설치하고 로그인',
    installEn: 'Install Antigravity CLI (`agy`) and sign in',
  },
];

export function isExecutableFile(filePath, platform = process.platform) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform === 'win32') return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function extractNodeEntryFromCmd(cmdPath, existsSync = fs.existsSync, readFileSync = fs.readFileSync) {
  let content;
  try {
    content = readFileSync(cmdPath, 'utf8');
  } catch {
    return undefined;
  }
  const cmdDir = path.dirname(cmdPath);
  const patterns = [
    /"%dp0%\\?([^"]+\.(?:c|m)?js)"/i,
    /"%~dp0\\?([^"]+\.(?:c|m)?js)"/i,
    /%dp0%\\?([^\s"]+\.(?:c|m)?js)/i,
    /%~dp0\\?([^\s"]+\.(?:c|m)?js)/i,
  ];
  for (const pattern of patterns) {
    const match = content.match(pattern);
    if (!match) continue;
    const candidate = path.resolve(cmdDir, match[1].replace(/^[\\/]+/, ''));
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function findCommandOnPath(command, options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.isExecutable ?? ((filePath) => isExecutableFile(filePath, platform));

  if (!command || typeof command !== 'string') return undefined;

  const hasSeparator = command.includes('/') || command.includes('\\');
  const winExts = platform === 'win32'
    ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
      .split(';')
      .map((ext) => ext.trim().toLowerCase())
      .filter(Boolean)
    : [''];

  // Prioritize native executables (.exe/.com) before script wrappers (.cmd/.bat) on Windows
  const orderedExts = platform === 'win32'
    ? [...new Set(['.exe', '.com', ...winExts])]
    : [''];

  const searchDirs = hasSeparator
    ? [path.dirname(path.resolve(command))]
    : (env.PATH || env.Path || '')
      .split(path.delimiter)
      .map((dir) => dir.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);

  const baseName = hasSeparator ? path.basename(command) : command;
  const hasExplicitExt = platform === 'win32' && /\.[a-z0-9]+$/i.test(baseName);

  // First pass: look for directly spawnable executables
  // Second pass (Windows): look for .cmd/.bat wrappers
  const directMatches = [];
  const wrapperMatches = [];

  for (const dir of searchDirs) {
    if (hasExplicitExt || platform !== 'win32') {
      const candidate = path.join(dir, baseName);
      if (exists(candidate)) {
        const lower = candidate.toLowerCase();
        if (platform === 'win32' && (lower.endsWith('.cmd') || lower.endsWith('.bat'))) {
          wrapperMatches.push(candidate);
        } else {
          directMatches.push(candidate);
        }
      }
      continue;
    }
    for (const ext of orderedExts) {
      const candidate = path.join(dir, baseName + ext);
      if (!exists(candidate)) continue;
      if (ext === '.cmd' || ext === '.bat') wrapperMatches.push(candidate);
      else directMatches.push(candidate);
    }
  }

  if (directMatches.length) {
    return { path: directMatches[0], isWrapper: false };
  }
  if (wrapperMatches.length) {
    const cmdPath = wrapperMatches[0];
    const nodeEntry = extractNodeEntryFromCmd(cmdPath, options.existsSync, options.readFileSync);
    return { path: cmdPath, isWrapper: true, nodeEntry };
  }
  return undefined;
}

export function detectAiClis(options = {}) {
  return AI_CLI_PRESETS.map((preset) => {
    const found = findCommandOnPath(preset.agent, options);
    return {
      ...preset,
      installed: Boolean(found),
      path: found?.path,
      isWrapper: Boolean(found?.isWrapper),
      nodeEntry: found?.nodeEntry,
    };
  });
}

export function resolveAgentConfig(detected) {
  if (detected.isWrapper && detected.nodeEntry) {
    return {
      agent: 'node',
      agentArgs: [detected.nodeEntry, ...detected.agentArgs],
      promptVia: detected.promptVia,
      wrappedViaNode: true,
    };
  }
  return {
    agent: detected.agent,
    agentArgs: [...detected.agentArgs],
    promptVia: detected.promptVia,
    wrappedViaNode: false,
  };
}
