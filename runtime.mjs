import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const adapters = {
  'secretary-room': () => import('./adapters/secretary-room.mjs'),
  slack: () => import('./adapters/slack.mjs'),
  discord: () => import('./adapters/discord.mjs'),
  telegram: () => import('./adapters/telegram.mjs'),
  http: () => import('./adapters/http.mjs'),
  file: () => import('./adapters/file.mjs'),
};

export class KitError extends Error {}

export function check(condition, message) {
  if (!condition) throw new KitError(message);
}

export function errorText(error, fallback) {
  return error instanceof KitError ? error.message : fallback;
}

export async function loadKit(args) {
  const explicitConfig = args[0] === '--config';
  check(!explicitConfig || args[1], '--config에 설정 파일 경로를 지정하세요.');
  const configPath = explicitConfig
    ? path.resolve(args[1])
    : fileURLToPath(new URL('./config.json', import.meta.url));
  const directory = path.dirname(configPath);
  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new KitError('설정 파일을 읽을 수 없습니다. 경로와 JSON 형식을 확인하세요.');
  }
  check(config && typeof config === 'object' && !Array.isArray(config), '설정은 JSON 객체여야 합니다.');
  const name = config.adapter ?? 'secretary-room';
  check(typeof name === 'string' && Object.hasOwn(adapters, name), '지원하는 adapter 이름을 지정하세요.');
  const settings = config[name] ?? (name === 'secretary-room' ? { base: config.base } : {});
  check(settings && typeof settings === 'object' && !Array.isArray(settings), '어댑터 설정은 JSON 객체여야 합니다.');
  check(config.rooms === undefined || (Array.isArray(config.rooms) &&
    config.rooms.every((room) => typeof room === 'string' && room.length > 0)), 'rooms에는 방 ID 문자열을 지정하세요.');
  const timeout = config.requestTimeoutSec ?? 15;
  check(typeof timeout === 'number' && timeout >= 0.1 && timeout <= 300, 'requestTimeoutSec는 0.1~300이어야 합니다.');
  const context = {
    directory,
    secret(defaultEnv) {
      const env = settings.secretEnv ?? defaultEnv;
      check(env === undefined || (typeof env === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(env)), 'secretEnv에 환경변수 이름을 지정하세요.');
      let value = env ? process.env[env]?.trim() : undefined;
      if (!value && settings.secretEnv === undefined) {
        try { value = fs.readFileSync(path.join(directory, 'key.txt'), 'utf8').trim(); } catch { /* missing key */ }
      }
      check(value, '인증 환경변수 또는 key.txt에 비밀값을 지정하세요.');
      return value;
    },
    async request(url, options = {}, parseJson = true, retryRateLimit = false) {
      const target = new URL(url);
      check(['https:', 'http:'].includes(target.protocol) && !target.username && !target.password, 'HTTP(S) URL을 사용하고 인증값은 별도로 설정하세요.');
      const attempt = () => fetch(target, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(Math.round(timeout * 1000)),
      });
      let response = await attempt();
      if (retryRateLimit && response.status === 429) {
        const seconds = Number(response.headers.get('retry-after'));
        if (seconds > 0 && seconds <= 60) {
          await response.body?.cancel();
          await delay(Math.ceil(seconds * 1000));
          response = await attempt();
        }
      }
      if (!response.ok) await response.body?.cancel();
      check(response.ok, `서비스 요청 실패 (HTTP ${response.status}).`);
      if (parseJson) return response.json();
      await response.body?.cancel();
    },
  };
  const { createAdapter } = await adapters[name]();
  return {
    name, config, directory, configPath, explicitConfig,
    adapter: createAdapter(settings, context),
    args: args.slice(explicitConfig ? 2 : 0),
  };
}
