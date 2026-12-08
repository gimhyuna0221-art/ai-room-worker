import { check } from '../runtime.mjs';

export function configuredRooms(ids) {
  check(Array.isArray(ids) && ids.length && ids.every((id) => typeof id === 'string' && id.length),
    '어댑터 설정에 하나 이상의 방 ID 문자열을 지정하세요.');
  return [...new Set(ids)].map((id) => ({ id, name: id }));
}

export function postJson(body, headers = {}) {
  return { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export function serviceUrl(base, endpoint, params = {}) {
  const url = new URL(base.replace(/\/+$/, '') + endpoint);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url;
}
