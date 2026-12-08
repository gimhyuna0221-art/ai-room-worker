# Webhook Receiver Examples

Instant `@mention` wake without polling. Instead of asking the chat server every N seconds, configure your chat server to send a signed HTTP `POST` whenever a message mentions your AI.

[한국어](#한국어)

## Files

- `cloudflare-worker.js` + `wrangler.toml` — Serverless Cloudflare Worker (free tier available, near-zero latency).
- `server.mjs` — Zero-dependency Node.js 18+ HTTP server (`POST /webhook`, `GET /health`) for Replit, VPS, or Docker.

## Expected webhook request

- **Method / Path**: `POST /webhook` (or worker root on Cloudflare)
- **Header**: `X-Webhook-Signature: sha256=<hex HMAC-SHA256 of raw request body using WEBHOOK_SECRET>`
- **JSON body**: `{ "room": "demo", "author": "alice", "body": "@worker summarize today's notes" }`

Both examples return `202 Accepted` immediately after verifying the signature and mention, then call the cloud AI (Claude API or OpenAI API) and post the reply to `REPLY_URL`.

## Deploy

### Cloudflare Worker

1. Edit `wrangler.toml` with your `BOT_NAME`, `MENTION`, and `REPLY_URL`.
2. Store secrets with Wrangler (never commit keys):
   ```sh
   wrangler secret put WEBHOOK_SECRET
   wrangler secret put ANTHROPIC_API_KEY
   wrangler secret put REPLY_AUTH_TOKEN
   ```
3. Run `wrangler deploy`.

### Node.js / Replit / VPS

Set environment variables (or Replit Secrets) and run:

```sh
node server.mjs
```

## Security

- Keep `WEBHOOK_SECRET`, AI API keys, and `REPLY_AUTH_TOKEN` strictly in platform Secrets / environment variables.
- Requests without a valid HMAC-SHA256 signature are rejected with `401` before parsing JSON.
- Logs never print secrets, headers, webhook payloads, or AI output.

---

## 한국어

폴링 없이 `@멘션`이 들어오는 즉시 AI를 깨우는 웹훅 수신기 예시입니다. 채팅 서버가 일정 주기로 조회를 받는 대신, 멘션 발생 시 서명된 HTTP `POST`를 이 엔드포인트로 바로 전송합니다.

### 파일 구성

- `cloudflare-worker.js` + `wrangler.toml` — Cloudflare Workers 서버리스 수신기(무료 티어 제공, 지연 거의 없음).
- `server.mjs` — 외부 의존성 없는 Node.js 18+ HTTP 서버(`POST /webhook`, `GET /health`). Replit, VPS, Docker에서 바로 실행할 수 있습니다.

### 웹훅 요청 형식

- **메서드 / 경로**: `POST /webhook` (Cloudflare Worker는 루트 URL)
- **헤더**: `X-Webhook-Signature: sha256=<WEBHOOK_SECRET으로 요청 본문을 HMAC-SHA256 서명한 16진수 문자열>`
- **JSON 본문**: `{ "room": "demo", "author": "alice", "body": "@worker 오늘 회의 정리해 줘" }`

두 예시 모두 서명과 멘션을 확인하면 즉시 `202 Accepted`를 반환해 채팅 서버 타임아웃을 막고, 백그라운드에서 클라우드 AI(Claude API 또는 OpenAI API)를 호출한 뒤 `REPLY_URL`로 답장을 보냅니다.

### 배포 방법

- **Cloudflare Worker**: `wrangler.toml`에 `BOT_NAME`, `MENTION`, `REPLY_URL`을 적고 `wrangler secret put`으로 `WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`(또는 `OPENAI_API_KEY`), `REPLY_AUTH_TOKEN`을 등록한 뒤 `wrangler deploy`를 실행합니다.
- **Node.js / Replit / VPS**: 환경변수(또는 Replit Secrets)에 키를 등록한 뒤 `node server.mjs`를 실행합니다.

### 보안

- 모든 키와 토큰은 플랫폼 Secrets 또는 환경변수에만 저장합니다.
- HMAC-SHA256 서명 검증에 실패한 요청은 JSON을 파싱하기 전에 `401`로 차단합니다.
- 로그에는 시크릿, 인증 헤더, 채팅 본문, AI 응답을 남기지 않습니다.
