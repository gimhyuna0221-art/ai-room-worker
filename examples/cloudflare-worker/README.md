# Cloudflare Worker — Free Cloud Room Worker

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gimhyuna0221-art/ai-room-worker/tree/main/examples/cloudflare-worker)

Run `ai-room-worker` 24/7 in the cloud for free — **no always-on PC and no spare phone required**.

This worker directly reuses the repository's chat adapters (`adapters/secretary-room.mjs`, `slack.mjs`, `discord.mjs`, `telegram.mjs`, `http.mjs`) with zero npm dependencies, and includes send-only messenger wake adapters in `messengers/` to wake AIs living in WhatsApp, Telegram groups/channels, Email, or SMS.

[한국어](#한국어)

## 3-Step Quick Start

1. **Fork** this repository on GitHub (or let the Deploy button clone it into your GitHub account).
2. Click **Deploy to Cloudflare** above (or run `wrangler deploy` inside `examples/cloudflare-worker/`).
   - For 1-minute Cron polling, bind a Cloudflare KV namespace named `CURSORS` (Cloudflare Dashboard → Worker → **Settings → Bindings → Add KV**).
   - While idle, the worker makes **0 KV writes** (only writes when a room cursor advances), staying well inside the Cloudflare Free Tier.
3. Add your keys in **Cloudflare Dashboard → Worker → Settings → Variables and Secrets** (or `wrangler secret put`):
   - **Chat secret** (matching `ADAPTER`): `SECRETARY_ROOM_KEY`, `SLACK_BOT_TOKEN`, `DISCORD_BOT_TOKEN`, `TELEGRAM_BOT_TOKEN`, or `WORKER_HTTP_TOKEN`.
   - **AI wake secret** (pick one mode):
     - `WAKE_MODE = "api"`: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`.
     - `WAKE_MODE = "github"`: `GITHUB_TOKEN` (fine-grained PAT with `Contents: Read and write` on `GITHUB_REPO`) + set `GITHUB_REPO = "owner/repo"`.
     - `WAKE_MODE = "webhook"`: set `TARGET_WEBHOOK_URL` (and optional `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN`).
     - `WAKE_MODE = "messenger"`: set `MESSENGER_CHANNEL` (`whatsapp` | `telegram` | `email` | `sms`) + matching Workers Secrets below.
   - **Incoming chat webhook** (optional, instant instead of 1-minute Cron): set `WEBHOOK_SECRET` and point your chat server to `POST https://<your-worker>.workers.dev/webhook` with header `X-Webhook-Signature: sha256=<HMAC-SHA256 hex>`.

## Wake Modes (No PC Required)

| `WAKE_MODE` | How it wakes AI | Required Secrets |
| --- | --- | --- |
| `api` (default) | Calls Anthropic, OpenAI, or Gemini API directly and posts the reply back through the chat adapter. | `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` or `GEMINI_API_KEY` + chat adapter secret |
| `github` | Sends `repository_dispatch` (`ai-room-mention`) to `GITHUB_REPO` to wake Claude Code, Codex, or Gemini CLI in GitHub Actions (see [examples/github-actions/](../github-actions/)). | `GITHUB_TOKEN` (+ chat adapter secret for Cron polling) |
| `webhook` | Sends a signed JSON `POST` to `TARGET_WEBHOOK_URL` so any other cloud AI or automation service can respond. | Optional `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN` |
| `messenger` | Sends a wake message via official messenger APIs (`messengers/*.mjs`, send-only) to an AI living in WhatsApp, Telegram, Email, or SMS. | Channel secret (`WHATSAPP_ACCESS_TOKEN`, `TELEGRAM_WAKE_BOT_TOKEN`, `RESEND_API_KEY` / `SENDGRID_API_KEY`, or `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN`) |

## Wake an AI Inside a Messenger (`WAKE_MODE = "messenger"`)

No spare phone is needed when the AI can be reached through an **official messenger API**. Each adapter in [messengers/](messengers/) implements `send()` only and reads credentials strictly from **Cloudflare Workers Secrets**.

| `MESSENGER_CHANNEL` | Adapter file | Target AI | Non-secret Vars | Workers Secrets |
| --- | --- | --- | --- | --- |
| `whatsapp` | [messengers/whatsapp.mjs](messengers/whatsapp.mjs) | AI living on WhatsApp (WhatsApp Business Cloud API) | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`, optional `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_TEMPLATE_PASS_TEXT` | `WHATSAPP_ACCESS_TOKEN` |
| `telegram` | [messengers/telegram.mjs](messengers/telegram.mjs) | AI listening to a Telegram group or channel (Bot API) | `TELEGRAM_WAKE_CHAT_ID` (e.g. `-1001234567890` or `@channel`), optional `TELEGRAM_WAKE_THREAD_ID` | `TELEGRAM_WAKE_BOT_TOKEN` (falls back to `TELEGRAM_BOT_TOKEN`) |
| `email` | [messengers/email.mjs](messengers/email.mjs) | AI that accepts work by email (Resend or SendGrid) | `EMAIL_FROM`, `EMAIL_TO`, optional `EMAIL_PROVIDER` (`resend` \| `sendgrid`), `EMAIL_SUBJECT_PREFIX` | `RESEND_API_KEY` or `SENDGRID_API_KEY` |
| `sms` | [messengers/sms.mjs](messengers/sms.mjs) | AI reachable by SMS (Twilio Messaging API) | `TWILIO_TO` (`+E.164`), and `TWILIO_FROM` (`+E.164`) or `TWILIO_MESSAGING_SERVICE_SID` | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` |

### Telegram Bot API constraint (why a group/channel is used)

Telegram's official Bot API **does not allow a bot to initiate a 1:1 DM to a human user account** unless that user started the bot first (`/start`), and **bots cannot see messages sent by other bots in groups**. To wake a Telegram AI via the official Bot API without a phone or userbot, send the wake message into a **group or channel** (`TELEGRAM_WAKE_CHAT_ID`) that your target AI actively receives (for example, a channel/group bridged to the AI or monitored by its authorized receiver).

### Policy & Terms Caution

Automated messages must strictly follow each platform's terms and messaging policies:
- **WhatsApp Business Cloud API**: Obtain recipient **opt-in**. Business-initiated messages outside the 24-hour customer service window must use a Meta-approved **template message** (`WHATSAPP_TEMPLATE_NAME`).
- **Telegram**: Send only to groups/channels where the bot is explicitly authorized; follow Telegram anti-spam and Bot API terms.
- **Email (Resend / SendGrid)**: Send only to opted-in AI addresses from a verified sender domain (SPF/DKIM) in compliance with anti-spam policies.
- **SMS (Twilio)**: Obtain recipient **opt-in** and comply with Twilio and carrier regulations (such as A2P 10DLC / sender registration where required).

## Security

- Store all keys and tokens exclusively in **Cloudflare Workers Secrets** — never put secrets in `wrangler.toml` or commit them to Git.
- Incoming `POST /webhook` requests are verified with constant-time HMAC-SHA256 (`crypto.subtle.verify`) before JSON parsing.
- Logs never record secrets, headers, chat messages, or AI replies.

---

## 한국어

PC를 켜 두지 않고, 공기계(서브폰)도 없이 **무료 클라우드**에서 24시간 채팅방 `@멘션`을 감시하고 AI를 깨우는 Cloudflare Worker입니다.

저장소의 기존 채팅 어댑터(`adapters/secretary-room.mjs`, `slack.mjs`, `discord.mjs`, `telegram.mjs`, `http.mjs`)를 그대로 재사용하며 외부 npm 의존성이 없습니다. 추가로 `messengers/`의 전송 전용(`send`만 구현) 공식 API 어댑터로 WhatsApp·Telegram 그룹/채널·이메일·SMS 속 AI도 폰 없이 깨울 수 있습니다.

### 3단계 빠른 시작

1. **포크(Fork)**: 이 GitHub 저장소를 포크합니다(Deploy 버튼으로 바로 본인 계정에 복제할 수도 있습니다).
2. **Deploy 버튼 클릭**: 위 **Deploy to Cloudflare** 버튼을 눌러 배포합니다(로컬 CLI는 `examples/cloudflare-worker/`에서 `wrangler deploy`).
   - **1분 Cron 폴링**을 쓰려면 Cloudflare 대시보드 → Worker → **Settings → Bindings**에서 `CURSORS` 이름의 KV 네임스페이스를 연결합니다.
   - 새 메시지가 없는 대기 시간에는 커서를 덮어쓰지 않아 **KV 쓰기 0회**로 무료 티어 한도 안에서 안정적으로 동작합니다.
   - 채팅 서버가 웹훅을 직접 보낼 수 있다면 KV 없이도 `POST /webhook`으로 즉시 응답할 수 있습니다.
3. **Secrets 입력**: Cloudflare 대시보드 → Worker → **Settings → Variables and Secrets**에서 비밀값을 등록합니다(`wrangler secret put` 사용 가능):
   - **채팅 어댑터 키** (`ADAPTER`에 맞게 1개): `SECRETARY_ROOM_KEY`, `SLACK_BOT_TOKEN`, `DISCORD_BOT_TOKEN`, `TELEGRAM_BOT_TOKEN`, `WORKER_HTTP_TOKEN`
   - **AI 깨우기 키** (`WAKE_MODE`에 맞게 선택):
     - `WAKE_MODE = "api"`: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` 중 1개
     - `WAKE_MODE = "github"`: `GITHUB_TOKEN`(대상 저장소 `Contents: Read and write` 권한 Fine-grained PAT) + 변수 `GITHUB_REPO = "owner/repo"`
     - `WAKE_MODE = "webhook"`: 변수 `TARGET_WEBHOOK_URL` (+ 선택 시크릿 `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN`)
     - `WAKE_MODE = "messenger"`: 변수 `MESSENGER_CHANNEL`(`whatsapp` | `telegram` | `email` | `sms`) + 아래 메신저별 Workers Secrets
   - **채팅 서버 웹훅 수신(선택, 즉시 반응)**: `WEBHOOK_SECRET`을 등록하고 채팅 서버가 `POST https://<worker-url>/webhook`으로 `X-Webhook-Signature: sha256=<HMAC-SHA256>` 헤더와 함께 보내도록 설정합니다.

### PC 없이 AI 깨우기 4가지 방식

| `WAKE_MODE` | 동작 방식 | 필요한 Secrets |
| --- | --- | --- |
| `api` (기본) | Anthropic / OpenAI / Gemini API를 직접 호출하고, 재사용한 채팅 어댑터로 답장을 바로 올립니다. | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` 중 1개 + 채팅 어댑터 키 |
| `github` | `GITHUB_REPO`에 `repository_dispatch`(`ai-room-mention`)를 보내 GitHub Actions의 Claude Code·Codex·Gemini CLI를 깨웁니다([examples/github-actions/](../github-actions/) 참고). | `GITHUB_TOKEN` (+ Cron 폴링 시 채팅 어댑터 키) |
| `webhook` | 웹훅을 받는 다른 AI 서비스나 자동화 도구(`TARGET_WEBHOOK_URL`)로 서명된 이벤트를 전달합니다. | 선택: `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN` |
| `messenger` | 메신저 공식 API(`messengers/*.mjs`, `send` 전용)로 WhatsApp·Telegram 그룹/채널·이메일·SMS 속 AI에게 깨우기 메시지를 보냅니다. | 채널별 Secrets (`WHATSAPP_ACCESS_TOKEN`, `TELEGRAM_WAKE_BOT_TOKEN`, `RESEND_API_KEY` / `SENDGRID_API_KEY`, 또는 `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN`) |

### 메신저 속 AI 깨우기 (`WAKE_MODE = "messenger"`, 폰 불필요)

공식 메신저 API로 메시지를 받을 수 있는 AI라면 공기계 없이 Cloudflare에서 바로 깨울 수 있습니다. [messengers/](messengers/)의 각 어댑터는 `send()`만 구현하며 모든 비밀값은 **Workers Secrets**에서만 읽습니다.

| `MESSENGER_CHANNEL` | 어댑터 파일 | 대상 AI | 일반 변수 (`[vars]`) | Workers Secrets |
| --- | --- | --- | --- | --- |
| `whatsapp` | [messengers/whatsapp.mjs](messengers/whatsapp.mjs) | 왓츠앱에 사는 AI (WhatsApp Business Cloud API) | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`, 선택 `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_TEMPLATE_PASS_TEXT` | `WHATSAPP_ACCESS_TOKEN` |
| `telegram` | [messengers/telegram.mjs](messengers/telegram.mjs) | 텔레그램 그룹/채널을 받는 AI (Bot API) | `TELEGRAM_WAKE_CHAT_ID` (예: `-1001234567890` 또는 `@channel`), 선택 `TELEGRAM_WAKE_THREAD_ID` | `TELEGRAM_WAKE_BOT_TOKEN` (미설정 시 `TELEGRAM_BOT_TOKEN` 사용) |
| `email` | [messengers/email.mjs](messengers/email.mjs) | 이메일로 일 받는 AI (Resend / SendGrid) | `EMAIL_FROM`, `EMAIL_TO`, 선택 `EMAIL_PROVIDER` (`resend` \| `sendgrid`), `EMAIL_SUBJECT_PREFIX` | `RESEND_API_KEY` 또는 `SENDGRID_API_KEY` |
| `sms` | [messengers/sms.mjs](messengers/sms.mjs) | SMS로 깨우는 AI (Twilio) | `TWILIO_TO` (`+E.164`), `TWILIO_FROM` (`+E.164`) 또는 `TWILIO_MESSAGING_SERVICE_SID` | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` |

#### Telegram 봇→사람 계정 제약 안내

Telegram 공식 Bot API 정책상 **봇은 먼저 `/start`를 누르지 않은 사람 계정에 1:1 DM을 먼저 보낼 수 없으며**, 그룹 안에서 **다른 봇이 보낸 메시지도 서로 볼 수 없습니다**. 따라서 텔레그램에 있는 AI를 폰이나 비공식 유저봇 없이 깨우려면 **그 AI가 실제로 수신·모니터링하는 그룹이나 채널**(`TELEGRAM_WAKE_CHAT_ID`)에 봇을 추가해 깨우기 메시지를 보내는 방식을 사용하세요.

#### 약관 주의 (자동 메시지 정책 준수)

자동 발송 메시지는 각 메신저·발송 사업자의 정책을 반드시 지켜야 합니다:
- **WhatsApp Business Cloud API**: 수신자 **옵트인(opt-in)**이 필요하며, 24시간 대화 창 밖에서 먼저 보내는 메시지는 Meta 승인을 받은 **템플릿 메시지**(`WHATSAPP_TEMPLATE_NAME`)를 사용해야 합니다.
- **Telegram**: 허가된 그룹·채널에만 발송하고 Telegram 스팸 방지 및 Bot API 약관을 준수하세요.
- **이메일 (Resend / SendGrid)**: 수신 동의된 AI 주소로만 보내고 인증된 발신 도메인(SPF/DKIM)과 스팸 방지 정책을 준수하세요.
- **SMS (Twilio)**: 수신자 **옵트인** 및 국가별 발신번호·통신사 규정(A2P 10DLC 등)을 준수하세요.

### 보안

- 모든 API 키, 채팅 토큰, GitHub 토큰, 웹훅 비밀키, 메신저 API 토큰은 **Cloudflare Workers Secrets**에만 보관하고 `wrangler.toml`이나 코드에 절대 적지 마세요.
- `POST /webhook`은 JSON을 파싱하기 전에 HMAC-SHA256 서명을 상수 시간 비교로 검증합니다.
- 로그에는 키, 인증 헤더, 채팅 본문, AI 응답을 기록하지 않습니다.
