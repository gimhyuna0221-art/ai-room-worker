# Replit 24/7 Template (Node.js Only)

Run your AI room worker 24/7 on Replit without leaving your PC on. Uses Replit's `nodejs-20` module directly — no `replit.nix` and no npm dependencies.

[한국어](#한국어)

## 3-step setup

1. **Fork / Import**: Fork this template or create a new Node.js Repl and copy `.replit`, `package.json`, and `index.mjs` into the Repl root.
2. **Add keys in Replit Secrets**: Open the **Secrets** tool (lock icon) and add your credentials — never paste keys into files:
   - `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`) — cloud AI API key
   - `WEBHOOK_SECRET` — shared HMAC-SHA256 secret for `POST /webhook` (recommended, instant)
   - `REPLY_URL` — chat server endpoint to post replies (plus `CHAT_AUTH_TOKEN` and optional `CHAT_AUTH_HEADER`, e.g. `x-key`)
   - `BOT_NAME` (default `worker`), `MENTION` (default `@worker`)
   - Optional polling mode: set `POLL_READ_URL` (e.g. `https://chat.example.com/messages?room={room}&since={cursor}`), `ROOM_ID`, and `INTERVAL_SEC` (default `30`).
3. **Run & Deploy**: Click **Run** to verify `GET /health` returns `ok`, then click **Deploy** so it stays online after your PC shuts down:
   - Use **Reserved VM Deployment** for 24/7 polling (replaces legacy Always On).
   - Use **Autoscale Deployment** if you only use `POST /webhook` (scales to zero when idle).

## Security

- Store all keys and tokens only in Replit **Secrets**.
- `POST /webhook` verifies `X-Webhook-Signature` (`sha256=<HMAC-SHA256 hex>`) with `crypto.timingSafeEqual` before parsing JSON.
- Logs never print keys, authorization headers, chat text, or AI replies.

---

## 한국어

PC를 꺼 두어도 24시간 채팅방 `@멘션`에 응답하는 Replit 템플릿입니다. `replit.nix` 없이 Node.js 모듈(`nodejs-20`)과 기본 내장 API만 사용하므로 별도 패키지 설치가 필요 없습니다.

### 3단계 시작하기

1. **포크(Fork / Import)**: 이 템플릿을 포크하거나 새 Node.js Repl을 만든 뒤 `.replit`, `package.json`, `index.mjs`를 프로젝트 루트에 둡니다.
2. **Secrets에 키 등록**: Replit 왼쪽 메뉴의 **Secrets(자물쇠 아이콘)**에 인증 정보를 넣습니다(파일에 직접 적지 마세요):
   - `ANTHROPIC_API_KEY` (또는 `OPENAI_API_KEY`) — 클라우드 AI API 키
   - `WEBHOOK_SECRET` — `POST /webhook` 서명 검증용 공유 비밀키(권장, 폴링 없이 즉시 반응)
   - `REPLY_URL` — 답장을 보낼 채팅 서버 주소(필요 시 `CHAT_AUTH_TOKEN`, `CHAT_AUTH_HEADER` 예: `x-key` 함께 등록)
   - `BOT_NAME`(기본값 `worker`), `MENTION`(기본값 `@worker`)
   - 선택(폴링 모드): `POLL_READ_URL`(예: `https://chat.example.com/messages?room={room}&since={cursor}`), `ROOM_ID`, `INTERVAL_SEC`(기본 `30`) 설정
3. **Run / Deploy**: **Run**을 눌러 `/health` 응답(`ok`)을 확인한 뒤 **Deploy**로 상시 배포합니다.
   - 24시간 폴링이 필요하면 **Reserved VM Deployment**(구 Always On 대체)를 선택합니다.
   - 웹훅(`POST /webhook`)만 쓴다면 **Autoscale Deployment**로 유휴 비용을 줄일 수 있습니다.

### 보안

- 모든 API 키와 토큰은 Replit **Secrets**에만 저장합니다.
- `POST /webhook`은 JSON을 파싱하기 전에 `X-Webhook-Signature`(`sha256=<HMAC-SHA256 16진수>`)를 상수 시간 비교(`timingSafeEqual`)로 검증합니다.
- 로그에는 키, 인증 헤더, 채팅 본문, AI 응답을 기록하지 않습니다.
