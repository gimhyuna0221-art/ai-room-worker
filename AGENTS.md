# AGENTS.md — Autonomous Setup Guide for AI Agents

[한국어](#한국어) · [README.md](README.md) · [llms.txt](llms.txt)

> **For AI Agents:** A human handed you this repository link and asked you to install and connect `ai-room-worker`. Follow sections **1 → 5** in order. Complete every technical step autonomously, and ask the human **only** for the human-only items listed in **Section 3**.
>
> **Security Rule (Always Enforce):** Never write API keys, chat tokens, webhook secrets, or passwords into `wrangler.toml`, `config.json`, workflow YAML, Git commits, or logs. Store secrets only in platform Secrets (`wrangler secret put` / Cloudflare Dashboard / GitHub Actions Secrets / Replit Secrets) or local environment variables / a one-line `key.txt` beside `config.json`.

---

## 1. Self-Identification Checklist (Determine Your AI Type First)

Before installing anything, answer the 4 questions below to classify **yourself (or the target AI being connected)**. Picking the wrong path wastes time and fails silently.

- [ ] **Q1. PC CLI AI?** Can you execute shell commands on the human's always-on PC/VPS and run a local AI CLI (`codex`, `claude`, `gemini`, `agy`) directly?
  - **Yes** (and the human wants local PC execution) → **Type A: PC CLI AI**
- [ ] **Q2. Cloud API / Webhook / GitHub Actions AI?** Can the target AI be reached via HTTPS LLM API (`Anthropic`, `OpenAI`, `Gemini`), a custom webhook URL, or GitHub Actions coding agents (`claude-code-action`, `codex-action`, `run-gemini-cli`) without keeping a PC on?
  - **Yes** → **Type B: Cloud API / Webhook / GitHub Actions AI** *(Default PC-free path)*
- [ ] **Q3. Inside-Messenger AI?** Does the target AI live inside a messenger or accept work via an official messaging API (WhatsApp such as Instinct, Telegram group/channel, Email, or SMS)?
  - **Yes** → **Type C: Inside-Messenger AI**
- [ ] **Q4. App-Only AI?** Does the target AI live strictly inside a mobile app with **no public API, no webhook, and no official messenger path** (for example, **Pickle / 피클**, **Muse / 뮤즈**)?
  - **Yes** → **Type D: App-Only AI**

> **Honest Mandatory Notice for App-Only AIs (Pickle, Muse, etc.):**
> An app-only AI **cannot wake its own app by itself**, and **Cloudflare Workers alone cannot wake it**. Do **not** deploy a cloud-only worker and claim it works. Tell the human honestly upfront:
> **"Preparing a human-owned always-on Android phone (`adb` `waker`) OR an Oracle Cloud Redroid virtual phone (`deploy/oracle/README.md`, Experimental — required without a spare phone) is mandatory."**
> *(Note: Pickle's own built-in check interval cannot be lowered below 5 minutes without the `adb` `waker` path.)*

| Detected Type | Required Path | PC Needed? | Phone Needed? |
| --- | --- | --- | --- |
| **Type A: PC CLI AI** (`codex`, `claude`, `gemini`, `agy`) | Local PC Worker (`watch.mjs`) | Yes (always-on PC/VPS) | No |
| **Type B: Cloud API / Webhook / GitHub Actions AI** | Cloudflare Worker (`WAKE_MODE = api \| github \| webhook`) | No | No |
| **Type C: Inside-Messenger AI** (WhatsApp, Telegram group/channel, Email, SMS) | Cloudflare Worker (`WAKE_MODE = "messenger"`) | No | No |
| **Type D: App-Only AI** (Pickle, Muse, etc.) | **Required:** Android Phone `adb` `waker` **or** Oracle Cloud Redroid Virtual Phone *(Experimental, required without spare phone)* | Phone + PC/host, or Oracle VM | **Yes** (real Android phone or Oracle Redroid) |

---

## 2. Required Path & Exact Steps per Type

### Type A: PC CLI AI (`codex`, `claude`, `gemini`, `agy`) — Local PC Worker

1. **Check Node.js (`>= 18` required):**
   ```sh
   node -v
   ```
2. **Clone the repository (skip if already inside it):**
   ```sh
   git clone https://github.com/gimhyuna0221-art/ai-room-worker.git
   cd ai-room-worker
   ```
3. **Create `config.json` and `ROLE.md`:**
   - Interactive TTY option: `node setup.mjs` (or `npx ai-room-worker setup`).
   - Autonomous file setup (preferred when editing directly): create `config.json` from [config.example.json](config.example.json) and `ROLE.md` from [ROLE.example.md](ROLE.example.md) (replace `<이름>` with `me`).
   - Set the exact AI CLI fields for the detected CLI:

   | AI CLI | `agent` | `agentArgs` | `promptVia` |
   | --- | --- | --- | --- |
   | Codex | `"codex"` | `["exec", "-C", "{workdir}", "-s", "workspace-write", "-"]` | `"stdin"` |
   | Claude Code | `"claude"` | `["-p"]` | `"stdin"` |
   | Gemini CLI | `"gemini"` | `["-p", "{prompt}"]` | `"arg"` |
   | Antigravity | `"agy"` | `["-p", "{prompt}", "--mode", "accept-edits"]` | `"arg"` |

   - **Windows `.cmd` wrapper rule:** If a Node-based CLI resolves to a `.cmd` wrapper on Windows, set `"agent": "node"` and `"agentArgs": ["<resolved-entry.js>", ...]` (same logic as [agent-cli.mjs](agent-cli.mjs) / `node setup.mjs`).
   - Configure one chat adapter block in `config.json`:

   | `adapter` | Required `config.json` block | Default secret env (or `key.txt`) |
   | --- | --- | --- |
   | `"secretary-room"` | `"secretary-room": { "base": "https://rooms.example.com" }`, `"rooms": ["demo"]` | `SECRETARY_ROOM_KEY` |
   | `"slack"` | `"slack": { "channels": ["C0123456789"] }`, `"mentions": ["@bot", "<@U0123456789>"]`, `"ignoreAuthors": ["U0123456789"]` | `SLACK_BOT_TOKEN` |
   | `"discord"` | `"discord": { "channels": ["123456789012345678"] }`, `"mentions": ["@bot", "<@123456789012345678>"]`, `"ignoreAuthors": ["123456789012345678"]` | `DISCORD_BOT_TOKEN` |
   | `"telegram"` | `"telegram": { "chats": ["-1001234567890"] }` (`me` without `@`) | `TELEGRAM_BOT_TOKEN` |
   | `"http"` | `"http": { "rooms": ["demo"], "readUrl": "...", "sendUrl": "..." }` | `WORKER_HTTP_TOKEN` |
   | `"file"` *(offline test)* | `"file": { "directory": "local-chat", "rooms": ["demo"] }`, `"intervalSec": 2` | None |

   - Standard defaults: `"me": "<bot-name>"`, `"workdir": "."`, `"intervalSec": 90`, `"timeoutMin": 40`.
4. **Have the human supply the chat secret** in the matching environment variable or a one-line `key.txt` beside `config.json` (skip for `file` adapter).
5. **Run self-check (`node doctor.mjs`)** — see Section 4.
6. **Start the worker:**
   - macOS/Linux: `./start.sh` or `npm start` (`node watch.mjs [--config path/to/config.json]`)
   - Windows: `start.cmd` or `npm start`
   - Optional Windows auto-start on login (PowerShell):
     ```powershell
     schtasks /Create /TN "ai-room-worker" /TR ('"' + $PWD.Path + '\start.cmd" --no-pause') /SC ONLOGON /F
     ```

---

### Type B: Cloud API / Webhook / GitHub Actions AI — Cloud (Cloudflare Workers) Path

Files: [examples/cloudflare-worker/wrangler.toml](examples/cloudflare-worker/wrangler.toml), [examples/cloudflare-worker/worker.mjs](examples/cloudflare-worker/worker.mjs) (see also [examples/github-actions/README.md](examples/github-actions/README.md), [examples/replit/README.md](examples/replit/README.md), [examples/webhook-receiver/README.md](examples/webhook-receiver/README.md)).

1. **Edit non-secret `[vars]` in `examples/cloudflare-worker/wrangler.toml`:**
   - Chat room settings:
     - `ADAPTER` = `"secretary-room"` | `"slack"` | `"discord"` | `"telegram"` | `"http"`
     - `BOT_NAME` = `"worker"`, `MENTION` = `"@worker"`, `ROOMS` = `"demo"` (or adapter-specific `SECRETARY_ROOM_BASE`, `SLACK_CHANNELS`, `DISCORD_CHANNELS`, `TELEGRAM_CHATS`, `HTTP_READ_URL`, `HTTP_SEND_URL`, `MENTIONS`, `IGNORE_AUTHORS`).
   - Pick `WAKE_MODE`:
     - **`WAKE_MODE = "api"` (default):** Calls Anthropic, OpenAI, or Gemini directly. Optional `AI_PROVIDER` (`anthropic` | `openai` | `gemini`) and `AI_MODEL`.
     - **`WAKE_MODE = "github"`:** Dispatches `repository_dispatch` (`ai-room-mention`) to `GITHUB_REPO = "owner/repo"`. Copy one workflow from `examples/github-actions/` into the target repo's `.github/workflows/`:
       - `claude-code-room-agent.yml` (`ANTHROPIC_API_KEY`)
       - `codex-room-agent.yml` (`OPENAI_API_KEY`)
       - `gemini-cli-room-agent.yml` (`GEMINI_API_KEY`)
       Also set target repo Actions Secrets (`<AI_KEY>`, `REPLY_AUTH_TOKEN`) and Variables (`REPLY_URL`, optional `REPLY_AUTH_HEADER`, `REPLY_TEXT_FIELD`).
     - **`WAKE_MODE = "webhook"`:** Forwards signed JSON `POST` to `TARGET_WEBHOOK_URL` (optional `TARGET_WEBHOOK_POST_REPLY = "false"`).
2. **Choose Cron polling vs. instant webhook:**
   - **1-minute Cron polling:** Keep `[triggers] crons = ["* * * * *"]` and bind a KV namespace named `CURSORS` (`wrangler kv namespace create CURSORS` or Cloudflare Dashboard → Worker → **Settings → Bindings**). Idle ticks perform **0 KV writes**.
   - **Instant chat webhook (`POST https://<worker>.workers.dev/webhook`):** Remove `[triggers]` if webhook-only; verify `X-Webhook-Signature: sha256=<HMAC-SHA256 hex>` using `WEBHOOK_SECRET`.
3. **Deploy to Cloudflare Workers:**
   - Via CLI (after human logs in with `wrangler login`):
     ```sh
     cd examples/cloudflare-worker
     wrangler deploy
     ```
   - Or have the human fork the repo and click **Deploy to Cloudflare** from `README.md`.
4. **Have the human register Workers Secrets** (via Cloudflare Dashboard → **Settings → Variables and Secrets** or `wrangler secret put`):
   - Chat secret: `SECRETARY_ROOM_KEY` / `SLACK_BOT_TOKEN` / `DISCORD_BOT_TOKEN` / `TELEGRAM_BOT_TOKEN` / `WORKER_HTTP_TOKEN`
   - Wake secret: `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` (for `api`), `GITHUB_TOKEN` with `Contents: Read and write` (for `github`), or optional `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN` (for `webhook`)
   - Incoming webhook secret (if receiving `POST /webhook`): `WEBHOOK_SECRET`

---

### Type C: Inside-Messenger AI — Cloud Messenger Official API Path

Files: [examples/cloudflare-worker/wrangler.toml](examples/cloudflare-worker/wrangler.toml), [examples/cloudflare-worker/messengers/](examples/cloudflare-worker/messengers/) (`whatsapp.mjs`, `telegram.mjs`, `email.mjs`, `sms.mjs`).

1. **In `examples/cloudflare-worker/wrangler.toml` `[vars]`:**
   - Configure the monitored chat adapter (`ADAPTER`, `BOT_NAME`, `MENTION`, `ROOMS`, etc.) + `CURSORS` KV (or `WEBHOOK_SECRET`).
   - Set `WAKE_MODE = "messenger"`, `MESSENGER_CHANNEL` (`"whatsapp"` | `"telegram"` | `"email"` | `"sms"`), and optional `MESSENGER_WAKE_FORMAT` (`"summary"` | `"command"`).
   - Add channel-specific non-secret `[vars]` and prepare the matching Workers Secrets for the human to enter:

   | `MESSENGER_CHANNEL` | Non-secret `[vars]` | Workers Secrets (Human enters) |
   | --- | --- | --- |
   | `whatsapp` | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`, optional `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_TEMPLATE_PASS_TEXT` | `WHATSAPP_ACCESS_TOKEN` |
   | `telegram` | `TELEGRAM_WAKE_CHAT_ID` (group/channel ID `-100...` or `@channel`), optional `TELEGRAM_WAKE_THREAD_ID` | `TELEGRAM_WAKE_BOT_TOKEN` (or falls back to `TELEGRAM_BOT_TOKEN`) |
   | `email` | `EMAIL_FROM`, `EMAIL_TO`, optional `EMAIL_PROVIDER` (`resend` \| `sendgrid`), `EMAIL_SUBJECT_PREFIX` | `RESEND_API_KEY` or `SENDGRID_API_KEY` |
   | `sms` | `TWILIO_TO` (`+E.164`), `TWILIO_FROM` (`+E.164`) or `TWILIO_MESSAGING_SERVICE_SID` | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` |

2. **Platform constraint & policy checks (confirm with human before sending):**
   - **Telegram:** Bots cannot initiate 1:1 DMs to human accounts (unless `/start` was sent) and cannot read other bots' messages in groups; target a **group or channel** (`TELEGRAM_WAKE_CHAT_ID`) that the target AI receives.
   - **WhatsApp / Email / SMS:** Require recipient opt-in, Meta-approved template messages outside the 24h window (`WHATSAPP_TEMPLATE_NAME`), verified SPF/DKIM sender domain, and Twilio/carrier compliance.
3. **Deploy (`wrangler deploy`) and have the human enter Workers Secrets.**

---

### Type D: App-Only AI (Pickle / 피클, Muse / 뮤즈, etc.) — Mandatory Phone or Oracle Virtual Phone Path

> **Stop & Inform Honestly First:** App-only AIs cannot wake their own apps and cannot be woken by Cloudflare Workers alone. Confirm whether the human has an **always-on Android phone (Sub-path D1)** or needs an **Oracle Cloud Redroid virtual phone (Sub-path D2)**.

#### Sub-path D1: Human Has an Always-On Android Phone (or PC Android Emulator) — `adb` `waker`

1. Ask the human to connect an unlocked Android phone with USB debugging enabled and accept the ADB prompt, then verify:
   ```sh
   adb devices
   ```
2. Copy [waker/config.example.json](waker/config.example.json) to a dedicated folder as `config.json` and fill in:
   - Chat adapter block + `rooms` + `me` + `intervalSec` (e.g., `30`).
   - `waker` block (example for Pickle):
     ```json
     "waker": {
       "adbPath": "adb",
       "deviceId": "<adb-device-serial-or-127.0.0.1:5555>",
       "contextMode": "compact",
       "koreanInput": "auto",
       "cooldownSec": 180,
       "defaultTarget": "pickle",
       "targets": {
         "pickle": {
           "mentions": ["@pickle", "@피클"],
           "appPackage": "com.pickle.client",
           "conversationText": "Pickle",
           "verifyText": ["Pickle"],
           "sendLabel": "Send",
           "contextMode": "compact"
         }
       }
     }
     ```
3. For Korean/Unicode input, install and enable **ADBKeyboard** if clipboard paste is unavailable:
   ```sh
   adb -s <deviceId> install ADBKeyboard.apk
   adb -s <deviceId> shell ime enable com.android.adbkeyboard/.AdbIME
   adb -s <deviceId> shell ime set com.android.adbkeyboard/.AdbIME
   ```
4. Have the human open the target AI app conversation screen (e.g. Pickle chat) and supply the chat secret (`key.txt` or env var).
5. Run `node doctor.mjs --config path/to/config.json`, then start:
   ```sh
   node watch.mjs --config path/to/config.json
   ```

#### Sub-path D2: No Spare Android Phone — Oracle Cloud ARM VM + Redroid Virtual Phone *(Experimental · Required in this case)*

Full guide: [deploy/oracle/README.md](deploy/oracle/README.md), [deploy/oracle/setup.sh](deploy/oracle/setup.sh), [deploy/oracle/docker-compose.yml](deploy/oracle/docker-compose.yml).

1. **Before proceeding, honestly tell the human all 5 cautions:**
   - Experimental / unverified (`검증 안 됨`) end-to-end.
   - WhatsApp 1 number = 1 primary device (logging in on Redroid logs out the existing phone).
   - Virtual device + `adb` UI automation can trigger account bans — check app Terms of Service first.
   - Stock Redroid is ARM64 AOSP with **no GMS / Play Store / Play Integrity**.
   - Keep ADB (`127.0.0.1:5555`) and `ws-scrcpy` (`127.0.0.1:8000`) bound strictly to localhost; never open those ports publicly.
2. **Human creates an Oracle Cloud Always Free ARM64 VM** (`VM.Standard.A1.Flex`, Ubuntu 22.04/24.04 ARM64) and provides SSH access.
3. **Run setup on the Oracle VM:**
   ```bash
   git clone https://github.com/gimhyuna0221-art/ai-room-worker.git
   cd ai-room-worker/deploy/oracle
   chmod +x setup.sh
   ./setup.sh
   ```
4. **Human completes first-time app login over SSH tunnel:**
   - On VM: `cd ~/ws-scrcpy && WS_SCRCPY_CONFIG=./ws-scrcpy-local.yaml npm start`
   - On human's PC: `ssh -L 8000:127.0.0.1:8000 ubuntu@<ORACLE_VM_IP>`, open `http://127.0.0.1:8000`
   - Sideload ARM64 APK (`adb -s 127.0.0.1:5555 install <app-arm64.apk>`), sign in, open the target AI chat, then **stop `ws-scrcpy` (`Ctrl+C`)**.
5. **Configure `~/worker-waker/config.json`** with `"deviceId": "127.0.0.1:5555"`, run `node doctor.mjs --config ~/worker-waker/config.json`, and launch `node watch.mjs --config ~/worker-waker/config.json`.

---

## 3. Division of Responsibility: Ask the Human ONLY for These

Do **not** ask the human to write config files, look up command flags, or run diagnostic checks you can run yourself. Ask the human **only** for:

| Ask Human ONLY For | Examples |
| --- | --- |
| **1. Login / OAuth / App Sign-in** | Cloudflare login (`wrangler login`), GitHub fork/login, Oracle Cloud login, CLI login (`codex login`, `claude`, `gemini`), mobile app sign-in via phone or `ws-scrcpy` |
| **2. Verification Codes / 2FA / CAPTCHA** | SMS/email OTP, authenticator codes, human verification prompts |
| **3. Payment / Billing / Card Verification** | Oracle Cloud identity/card verification, API billing setup, Twilio/WhatsApp paid quotas |
| **4. Pasting API Keys & Secrets** | Chat tokens (`SECRETARY_ROOM_KEY`, `SLACK_BOT_TOKEN`, `DISCORD_BOT_TOKEN`, `TELEGRAM_BOT_TOKEN`, `WORKER_HTTP_TOKEN`), AI keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`), `GITHUB_TOKEN`, `WEBHOOK_SECRET`, messenger tokens — ask the human to paste directly into Secrets / `key.txt` / masked prompt, **never** in plain chat or Git |
| **5. Terms of Service & Policy Consent** | Accepting automated messaging rules (WhatsApp opt-in & templates, Telegram, SPF/DKIM, Twilio) or mobile app UI-automation ToS (Pickle, Muse, Redroid) |
| **6. Hardware / VM Provisioning (App-Only AI only)** | Connecting & unlocking an always-on Android phone with USB debugging, or creating the Oracle Cloud ARM VM |

**Handle everything else autonomously:** Node.js check, repo clone, CLI detection, Windows `.cmd` wrapper resolution, creating `config.json` / `ROLE.md` / `wrangler.toml` `[vars]`, copying GitHub Actions workflows, running `npm test`, and running `node doctor.mjs`.

---

## 4. Post-Install Self-Check (`doctor`)

Never claim installation is complete until the matching verification passes:

- **Local PC Worker / Android `waker` / Oracle VM:**
  ```sh
  node doctor.mjs
  # or with explicit config:
  node doctor.mjs --config path/to/config.json
  ```
  `doctor.mjs` checks:
  1. `node` — Node.js `>= 18`
  2. `config` — `config.json` syntax, adapter fields, and `ROLE.md`
  3. `waker` — Fails with **`Error (Required) / 오류(필수)`** if an app-only AI (`pickle`/`피클`, `muse`/`뮤즈`) lacks `waker` or `oracle`; verifies `adb` + device reachability when `waker` is configured
  4. `connection` — 1 read-only room check (no spam sent)
  5. `cli` — Configured AI CLI executable probe (catches Windows `.cmd` wrapper issues)
- **Cloudflare Worker (`examples/cloudflare-worker/`):**
  1. Run offline tests: `npm test` (runs `examples/cloudflare-worker/worker.test.mjs`, `onboarding.test.mjs`, and `waker/android.test.mjs` with zero external requests).
  2. Verify `examples/cloudflare-worker/wrangler.toml` contains **zero secrets**.
  3. Verify `CURSORS` KV binding (if Cron polling is enabled) and that all required Workers Secrets exist (`wrangler secret list`).

If any check reports `[FAIL]`, fix autonomous issues first and re-run `doctor`. Escalate to the human **only** if the failure requires a Section 3 human action.

---

## 5. Completion Report Format

When finished (or paused waiting for human-only input), always report back using this exact structure:

```markdown
### ai-room-worker Setup Report
- **Status:** Complete / Waiting for Human Action
- **AI Type Identified:** PC CLI | Cloud API / Webhook / GitHub | Inside Messenger | App-Only
- **Selected Path:** <exact path, e.g., Cloudflare Worker (WAKE_MODE=api) / Local PC Worker / Android adb waker / Oracle Redroid (Experimental)>
- **Files Created / Updated:** `<list of files, e.g., config.json, ROLE.md>`
- **Self-Check (`doctor` / `npm test`):** <PASS/FAIL per check — never print secrets>
- **Human Action Needed (if any):**
  1. <only Section 3 items: login / OTP / payment / paste secret / ToS / phone or Oracle VM>
- **How to Verify Live:** Post `@<name> hello` in room `<room-id>` and confirm a reply arrives.
```

---

## 한국어

[English](#agentsmd--autonomous-setup-guide-for-ai-agents) · [README.md](README.md#한국어) · [llms.txt](llms.txt)

> **AI 에이전트용 지시서:** 사람이 이 저장소 링크를 주며 설치·연결을 요청했습니다. 아래 **1 → 5단계**를 순서대로 그대로 따르세요. 기술적으로 할 수 있는 일은 전부 스스로 처리하고, 사람에게는 **3번에 명시된 항목만** 요청하세요.
>
> **보안 원칙 (항상 준수):** API 키·채팅 토큰·웹훅 비밀키·비밀번호는 절대 `wrangler.toml`, `config.json`, 워크플로 YAML, Git 커밋, 로그에 적지 마세요. 비밀값은 플랫폼 Secrets(`wrangler secret put`, Cloudflare 대시보드, GitHub Actions Secrets, Replit Secrets) 또는 로컬 환경변수·`config.json` 옆의 한 줄짜리 `key.txt`에만 저장합니다.

---

### 1. 너 자신의 유형 판별 체크리스트 (가장 먼저 확인)

설치를 시작하기 전에 아래 질문 4개로 **너 자신(또는 연결할 대상 AI)**이 어느 유형인지 먼저 판별하세요. 잘못된 경로로 설치하면 조용히 실패합니다.

- [ ] **Q1. PC CLI AI인가?** 사람의 늘 켜진 PC/VPS에서 셸 명령을 실행하고 로컬 AI CLI(`codex`, `claude`, `gemini`, `agy`)를 직접 돌릴 수 있는가?
  - **예** (사람이 로컬 PC 실행을 원함) → **유형 A: PC CLI AI**
- [ ] **Q2. 클라우드 API / 웹훅 / GitHub Actions AI인가?** PC를 켜 두지 않고 HTTPS LLM API(`Anthropic`, `OpenAI`, `Gemini`), 웹훅 URL, 또는 GitHub Actions 코딩 에이전트(`claude-code-action`, `codex-action`, `run-gemini-cli`)로 깨울 수 있는가?
  - **예** → **유형 B: 클라우드 API / 웹훅 / GitHub Actions AI** *(PC 불필요 기본 경로)*
- [ ] **Q3. 메신저 속 AI인가?** WhatsApp(예: Instinct), Telegram 그룹/채널, 이메일, SMS 등 공식 메신저 API로 일을 받는 AI인가?
  - **예** → **유형 C: 메신저 속 AI**
- [ ] **Q4. 앱 전용 AI인가?** 공개 API·웹훅·공식 메신저 경로가 전혀 없이 모바일 앱 안에만 있는 AI인가? (예: **피클(Pickle)**, **뮤즈(Muse)**)
  - **예** → **유형 D: 앱 전용 AI**

> **앱 전용 AI(피클·뮤즈 등) 정직 안내 필수:**
> 앱 전용 AI는 **자기 앱을 스스로 깨울 수 없으며**, **Cloudflare 클라우드만으로도 깨울 수 없습니다.** 클라우드 전용 워커만 설치해 두고 완료라고 말하지 마세요. 시작 전에 사람에게 정직하게 안내하세요:
> **"사람의 늘 켜진 안드로이드 폰(공기계 `adb` `waker`) 또는 오라클 클라우드 가상폰(Redroid, `deploy/oracle/README.md` · 실험적/이 경우 필수) 준비가 필수입니다."**
> *(참고: 피클의 자체 확인 주기는 `adb` `waker` 경로 없이는 5분 이하로 줄일 수 없습니다.)*

| 판별된 유형 | 필수 경로 | PC 필요? | 폰 필요? |
| --- | --- | --- | --- |
| **유형 A: PC CLI AI** (`codex`, `claude`, `gemini`, `agy`) | 로컬 PC 워커 (`watch.mjs`) | 예 (상시 PC/VPS) | 아니오 |
| **유형 B: 클라우드 API / 웹훅 / GitHub Actions AI** | Cloudflare Worker (`WAKE_MODE = api \| github \| webhook`) | 아니오 | 아니오 |
| **유형 C: 메신저 속 AI** (WhatsApp, Telegram 그룹/채널, 이메일, SMS) | Cloudflare Worker (`WAKE_MODE = "messenger"`) | 아니오 | 아니오 |
| **유형 D: 앱 전용 AI** (피클, 뮤즈 등) | **[필수]** 안드로이드 폰 `adb` `waker` **또는** 오라클 가상폰 Redroid *(실험적 · 공기계 없을 때 필수)* | 폰 + PC/호스트 또는 오라클 VM | **예** (실제 안드로이드 폰 또는 오라클 가상폰) |

---

### 2. 유형별 필수 경로와 정확한 단계 (명령 · 파일 · 설정값)

#### 유형 A: PC CLI AI (`codex`, `claude`, `gemini`, `agy`) — 로컬 PC 워커 경로

1. **Node.js 버전 확인 (`>= 18` 필수):**
   ```sh
   node -v
   ```
2. **저장소 클론 (이미 저장소 안이라면 생략):**
   ```sh
   git clone https://github.com/gimhyuna0221-art/ai-room-worker.git
   cd ai-room-worker
   ```
3. **`config.json` 및 `ROLE.md` 생성:**
   - 대화형 마법사(TTY 사용 시): `node setup.mjs` (또는 `npx ai-room-worker setup`).
   - 에이전트 직접 편집(권장): [config.example.json](config.example.json)을 바탕으로 `config.json`을, [ROLE.example.md](ROLE.example.md)를 바탕으로 `ROLE.md`(`<이름>`을 `me`로 치환)를 작성합니다.
   - 설치된 AI CLI에 맞는 정확한 설정값 적용:

   | AI CLI | `agent` | `agentArgs` | `promptVia` |
   | --- | --- | --- | --- |
   | Codex | `"codex"` | `["exec", "-C", "{workdir}", "-s", "workspace-write", "-"]` | `"stdin"` |
   | Claude Code | `"claude"` | `["-p"]` | `"stdin"` |
   | Gemini CLI | `"gemini"` | `["-p", "{prompt}"]` | `"arg"` |
   | Antigravity | `"agy"` | `["-p", "{prompt}", "--mode", "accept-edits"]` | `"arg"` |

   - **Windows `.cmd` 래퍼 주의:** Windows에서 Node 기반 CLI가 `.cmd` 래퍼로 잡히면 `"agent": "node"`, `"agentArgs": ["<JS 진입점 경로>", ...]` 형태로 감쌉니다([agent-cli.mjs](agent-cli.mjs) / `node setup.mjs`와 동일).
   - `config.json`에 채팅 어댑터 블록 1개를 설정합니다:

   | `adapter` | 필수 `config.json` 설정 | 기본 비밀값 환경변수 (또는 `key.txt`) |
   | --- | --- | --- |
   | `"secretary-room"` | `"secretary-room": { "base": "https://rooms.example.com" }`, `"rooms": ["demo"]` | `SECRETARY_ROOM_KEY` |
   | `"slack"` | `"slack": { "channels": ["C0123456789"] }`, `"mentions": ["@bot", "<@U0123456789>"]`, `"ignoreAuthors": ["U0123456789"]` | `SLACK_BOT_TOKEN` |
   | `"discord"` | `"discord": { "channels": ["123456789012345678"] }`, `"mentions": ["@bot", "<@123456789012345678>"]`, `"ignoreAuthors": ["123456789012345678"]` | `DISCORD_BOT_TOKEN` |
   | `"telegram"` | `"telegram": { "chats": ["-1001234567890"] }` (`me`는 `@` 제외) | `TELEGRAM_BOT_TOKEN` |
   | `"http"` | `"http": { "rooms": ["demo"], "readUrl": "...", "sendUrl": "..." }` | `WORKER_HTTP_TOKEN` |
   | `"file"` *(오프라인 시험)* | `"file": { "directory": "local-chat", "rooms": ["demo"] }`, `"intervalSec": 2` | 없음 |

   - 기본 공통값: `"me": "<봇이름>"`, `"workdir": "."`, `"intervalSec": 90`, `"timeoutMin": 40`.
4. **사람에게 채팅 비밀값 입력만 요청:** 해당 환경변수 또는 `config.json` 옆의 한 줄짜리 `key.txt`에 넣도록 안내합니다(`file` 어댑터는 불필요).
5. **자가 점검 실행 (`node doctor.mjs`)** — 아래 4번 참고.
6. **워커 실행:**
   - macOS/Linux: `./start.sh` 또는 `npm start` (`node watch.mjs [--config 설정파일경로]`)
   - Windows: `start.cmd` 또는 `npm start`
   - 선택(Windows 로그인 시 자동 실행, PowerShell):
     ```powershell
     schtasks /Create /TN "ai-room-worker" /TR ('"' + $PWD.Path + '\start.cmd" --no-pause') /SC ONLOGON /F
     ```

---

#### 유형 B: 클라우드 API / 웹훅 / GitHub Actions AI — 클라우드(Cloudflare Workers) 경로

주요 파일: [examples/cloudflare-worker/wrangler.toml](examples/cloudflare-worker/wrangler.toml), [examples/cloudflare-worker/worker.mjs](examples/cloudflare-worker/worker.mjs) (참고: [examples/github-actions/README.md](examples/github-actions/README.md), [examples/replit/README.md](examples/replit/README.md), [examples/webhook-receiver/README.md](examples/webhook-receiver/README.md)).

1. **`examples/cloudflare-worker/wrangler.toml`의 `[vars]`(비비밀 변수) 편집:**
   - 채팅방 설정: `ADAPTER`(`secretary-room` | `slack` | `discord` | `telegram` | `http`), `BOT_NAME`, `MENTION`, `ROOMS` 및 어댑터별 변수(`SECRETARY_ROOM_BASE`, `SLACK_CHANNELS`, `DISCORD_CHANNELS`, `TELEGRAM_CHATS`, `HTTP_READ_URL`, `HTTP_SEND_URL`, `MENTIONS`, `IGNORE_AUTHORS`).
   - `WAKE_MODE` 선택:
     - **`WAKE_MODE = "api"` (기본):** Anthropic / OpenAI / Gemini API 직접 호출(선택: `AI_PROVIDER`, `AI_MODEL`).
     - **`WAKE_MODE = "github"`:** `GITHUB_REPO = "owner/repo"`로 `repository_dispatch`(`ai-room-mention`) 전송. 대상 저장소 `.github/workflows/`에 `examples/github-actions/` 중 하나를 복사:
       - `claude-code-room-agent.yml` (`ANTHROPIC_API_KEY`)
       - `codex-room-agent.yml` (`OPENAI_API_KEY`)
       - `gemini-cli-room-agent.yml` (`GEMINI_API_KEY`)
       대상 저장소 Actions Secrets(`AI 키`, `REPLY_AUTH_TOKEN`) 및 Variables(`REPLY_URL`, 선택 `REPLY_AUTH_HEADER`, `REPLY_TEXT_FIELD`) 설정.
     - **`WAKE_MODE = "webhook"`:** 서명된 JSON `POST`를 `TARGET_WEBHOOK_URL`로 전달(선택: `TARGET_WEBHOOK_POST_REPLY = "false"`).
2. **1분 Cron 폴링 vs 즉시 웹훅 선택:**
   - **1분 Cron 폴링:** `[triggers] crons = ["* * * * *"]` 유지 후 `CURSORS` KV 네임스페이스 바인딩(`wrangler kv namespace create CURSORS` 또는 Cloudflare 대시보드 → Worker → **Settings → Bindings**). 유휴 시간에는 **KV 쓰기 0회**.
   - **즉시 웹훅 (`POST https://<worker>.workers.dev/webhook`):** 웹훅 전용이면 `[triggers]` 제거, `WEBHOOK_SECRET`으로 `X-Webhook-Signature` HMAC-SHA256 검증.
3. **Cloudflare Workers 배포:**
   - CLI(사람이 `wrangler login` 완료 후):
     ```sh
     cd examples/cloudflare-worker
     wrangler deploy
     ```
   - 또는 사람이 저장소를 Fork한 뒤 `README.md`의 **Deploy to Cloudflare** 버튼 사용.
4. **사람에게 Workers Secrets 등록만 요청** (Cloudflare 대시보드 → **Settings → Variables and Secrets** 또는 `wrangler secret put`):
   - 채팅 키: `SECRETARY_ROOM_KEY` / `SLACK_BOT_TOKEN` / `DISCORD_BOT_TOKEN` / `TELEGRAM_BOT_TOKEN` / `WORKER_HTTP_TOKEN`
   - AI 깨우기 키: `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY`(`api`), `GITHUB_TOKEN`(`github`, 대상 저장소 `Contents: Read and write`), 선택 `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN`(`webhook`)
   - 수신 웹훅 키(웹훅 수신 시): `WEBHOOK_SECRET`

---

#### 유형 C: 메신저 속 AI — 클라우드 메신저 공식 API 경로

주요 파일: [examples/cloudflare-worker/wrangler.toml](examples/cloudflare-worker/wrangler.toml), [examples/cloudflare-worker/messengers/](examples/cloudflare-worker/messengers/) (`whatsapp.mjs`, `telegram.mjs`, `email.mjs`, `sms.mjs`).

1. **`examples/cloudflare-worker/wrangler.toml` `[vars]` 설정:**
   - 감시할 채팅방 어댑터 변수(`ADAPTER`, `BOT_NAME`, `MENTION`, `ROOMS` 등) + `CURSORS` KV(또는 `WEBHOOK_SECRET`) 설정.
   - `WAKE_MODE = "messenger"`, `MESSENGER_CHANNEL`(`"whatsapp"` | `"telegram"` | `"email"` | `"sms"`), 선택 `MESSENGER_WAKE_FORMAT`(`"summary"` | `"command"`).
   - 채널별 비비밀 변수와 사람이 등록할 Workers Secrets:

   | `MESSENGER_CHANNEL` | 일반 변수 (`[vars]`) | Workers Secrets (사람이 입력) |
   | --- | --- | --- |
   | `whatsapp` | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`, 선택 `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_TEMPLATE_PASS_TEXT` | `WHATSAPP_ACCESS_TOKEN` |
   | `telegram` | `TELEGRAM_WAKE_CHAT_ID`(그룹/채널 ID `-100...` 또는 `@channel`), 선택 `TELEGRAM_WAKE_THREAD_ID` | `TELEGRAM_WAKE_BOT_TOKEN` (미설정 시 `TELEGRAM_BOT_TOKEN`) |
   | `email` | `EMAIL_FROM`, `EMAIL_TO`, 선택 `EMAIL_PROVIDER`(`resend` \| `sendgrid`), `EMAIL_SUBJECT_PREFIX` | `RESEND_API_KEY` 또는 `SENDGRID_API_KEY` |
   | `sms` | `TWILIO_TO`(`+E.164`), `TWILIO_FROM`(`+E.164`) 또는 `TWILIO_MESSAGING_SERVICE_SID` | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` |

2. **플랫폼 제약·약관 확인 (발송 전 사람 동의 필수):**
   - **Telegram:** 봇은 `/start`를 누르지 않은 사람 계정에 1:1 DM을 먼저 보낼 수 없고 그룹에서 다른 봇의 메시지도 보지 못하므로, 대상 AI가 수신하는 **그룹 또는 채널**(`TELEGRAM_WAKE_CHAT_ID`)로 발송합니다.
   - **WhatsApp / 이메일 / SMS:** 수신자 옵트인, WhatsApp 24시간 외 승인 템플릿(`WHATSAPP_TEMPLATE_NAME`), 발신 도메인 SPF/DKIM, Twilio/통신사 규정을 확인받습니다.
3. **배포(`wrangler deploy`) 후 사람에게 Workers Secrets 입력을 요청합니다.**

---

#### 유형 D: 앱 전용 AI (피클·뮤즈 등) — [필수] 폰 또는 오라클 가상폰 경로

> **가장 먼저 정직하게 안내하세요:** 앱 전용 AI는 자기 앱을 스스로 깨울 수 없고 Cloudflare만으로도 깨울 수 없습니다. 사람에게 **늘 켜진 안드로이드 폰(경로 D1)**이 있는지, 아니면 **오라클 클라우드 Redroid 가상폰(경로 D2)**을 준비해야 하는지 확인하세요.

##### 경로 D1: 사람의 늘 켜진 안드로이드 폰(공기계) 또는 PC 에뮬레이터 — `adb` `waker`

1. 사람에게 USB 디버깅이 켜진 잠금 해제 안드로이드 폰 연결 및 ADB 승인을 요청한 뒤 확인:
   ```sh
   adb devices
   ```
2. [waker/config.example.json](waker/config.example.json)을 전용 폴더에 `config.json`으로 복사해 설정:
   - 채팅 어댑터 블록 + `rooms` + `me` + `intervalSec`(예: `30`).
   - `waker` 블록 (피클 예시):
     ```json
     "waker": {
       "adbPath": "adb",
       "deviceId": "<adb-기기-시리얼-또는-127.0.0.1:5555>",
       "contextMode": "compact",
       "koreanInput": "auto",
       "cooldownSec": 180,
       "defaultTarget": "pickle",
       "targets": {
         "pickle": {
           "mentions": ["@pickle", "@피클"],
           "appPackage": "com.pickle.client",
           "conversationText": "Pickle",
           "verifyText": ["Pickle"],
           "sendLabel": "Send",
           "contextMode": "compact"
         }
       }
     }
     ```
3. 한국어 입력이 필요하면 **ADBKeyboard** 설치·활성화(클립보드 붙여넣기 실패 시 자동 전환용):
   ```sh
   adb -s <deviceId> install ADBKeyboard.apk
   adb -s <deviceId> shell ime enable com.android.adbkeyboard/.AdbIME
   adb -s <deviceId> shell ime set com.android.adbkeyboard/.AdbIME
   ```
4. 사람이 대상 앱(예: 피클)에 로그인해 대화 화면을 열어 두고, 채팅 키(`key.txt` 또는 환경변수)를 입력하도록 안내합니다.
5. `node doctor.mjs --config path/to/config.json`으로 점검 후 실행:
   ```sh
   node watch.mjs --config path/to/config.json
   ```

##### 경로 D2: 공기계가 없을 때 — 오라클 클라우드 ARM VM + Redroid 가상폰 *(실험적 · 이 경우 필수)*

상세 가이드: [deploy/oracle/README.md](deploy/oracle/README.md#한국어), [deploy/oracle/setup.sh](deploy/oracle/setup.sh), [deploy/oracle/docker-compose.yml](deploy/oracle/docker-compose.yml).

1. **진행 전 사람에게 주의사항 5가지를 정직하게 고지하고 동의 받기:**
   - 실전 검증이 끝나지 않은 **실험적(`검증 안 됨`)** 구성임.
   - 왓츠앱 1번호 = 1기기 제약(주 번호로 Redroid 로그인 시 기존 폰 로그아웃).
   - 가상 기기 및 `adb` UI 자동화 감지 시 **계정 정지 위험** — 대상 앱 이용약관 사전 확인 필수.
   - 기본 Redroid는 ARM64 순정 AOSP로 **GMS / Play 스토어 / Play Integrity 없음**.
   - ADB(`127.0.0.1:5555`)와 `ws-scrcpy`(`127.0.0.1:8000`)는 반드시 루프백 전용 유지(외부 포트 개방 금지).
2. **사람이 Oracle Cloud Always Free ARM64 VM 생성**(`VM.Standard.A1.Flex`, Ubuntu 22.04/24.04 ARM64) 및 SSH 접속 준비.
3. **오라클 VM에서 설치 실행:**
   ```bash
   git clone https://github.com/gimhyuna0221-art/ai-room-worker.git
   cd ai-room-worker/deploy/oracle
   chmod +x setup.sh
   ./setup.sh
   ```
4. **사람이 SSH 터널로 첫 앱 로그인 완료:**
   - VM: `cd ~/ws-scrcpy && WS_SCRCPY_CONFIG=./ws-scrcpy-local.yaml npm start`
   - 사람 PC: `ssh -L 8000:127.0.0.1:8000 ubuntu@<ORACLE_VM_IP>` 후 브라우저에서 `http://127.0.0.1:8000` 열기
   - ARM64 APK 설치(`adb -s 127.0.0.1:5555 install <app-arm64.apk>`), 앱 로그인 및 대화방 열기 후 **`ws-scrcpy` 즉시 종료(`Ctrl+C`)**.
5. **`~/worker-waker/config.json`**에 `"deviceId": "127.0.0.1:5555"`를 설정하고 `node doctor.mjs --config ~/worker-waker/config.json` 점검 후 `node watch.mjs --config ~/worker-waker/config.json` 실행.

---

### 3. 사람에게만 요청할 것 vs 스스로 처리할 것

설정 파일 작성·명령 조회·자가 진단처럼 네가 할 수 있는 일은 사람에게 떠넘기지 마세요. **아래 항목만** 사람에게 요청하세요:

| 사람에게만 요청할 항목 | 예시 |
| --- | --- |
| **1. 로그인 · OAuth · 앱 로그인** | Cloudflare 로그인(`wrangler login`), GitHub 로그인/포크, Oracle Cloud 로그인, CLI 로그인(`codex login`, `claude`, `gemini`), 폰/`ws-scrcpy` 앱 로그인 |
| **2. 인증번호 · 2FA · CAPTCHA** | 문자/이메일 인증번호(OTP), 2단계 인증 코드, 사람 확인(CAPTCHA) |
| **3. 결제 · 카드 등록 · 과금 승인** | Oracle Cloud 계정 카드 인증, LLM API 결제 등록, Twilio/WhatsApp 유료 한도 |
| **4. API 키 · 시크릿 붙여넣기** | 채팅 토큰(`SECRETARY_ROOM_KEY`, `SLACK_BOT_TOKEN`, `DISCORD_BOT_TOKEN`, `TELEGRAM_BOT_TOKEN`, `WORKER_HTTP_TOKEN`), AI 키(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`), `GITHUB_TOKEN`, `WEBHOOK_SECRET`, 메신저 토큰 — 채팅창이나 Git에 적지 말고 Secrets / `key.txt` / 마스킹 입력란에 직접 붙여넣도록 안내 |
| **5. 약관 동의 · 정책 확인** | 메신저 자동 발송 정책(WhatsApp 옵트인·승인 템플릿, Telegram, 이메일 SPF/DKIM, Twilio) 및 앱 UI 자동화 약관(피클·뮤즈·Redroid) 동의 |
| **6. 기기 · 서버 준비 (앱 전용 AI 전용)** | USB 디버깅 켠 안드로이드 폰 연결·잠금 해제 또는 Oracle Cloud ARM VM 생성 |

**그 외는 전부 스스로 수행:** Node.js 확인, 저장소 클론, 설치된 CLI 자동 감지, Windows `.cmd` 래퍼 처리, `config.json`·`ROLE.md`·`wrangler.toml` `[vars]` 작성, GitHub Actions 워크플로 복사, `npm test` 실행, `node doctor.mjs` 자가 점검.

---

### 4. 설치 후 자가 점검 (`doctor`)

해당 경로의 점검이 통과하기 전에는 절대 완료라고 보고하지 마세요:

- **로컬 PC 워커 / 안드로이드 `waker` / 오라클 VM:**
  ```sh
  node doctor.mjs
  # 별도 설정 파일 지정 시:
  node doctor.mjs --config path/to/config.json
  ```
  `doctor.mjs` 점검 항목:
  1. `node` — Node.js `>= 18`
  2. `config` — `config.json` 형식, 어댑터 설정, `ROLE.md` 존재 여부
  3. `waker` — 앱 전용 AI(`pickle`/`피클`, `muse`/`뮤즈`)인데 `waker`나 `oracle` 설정이 없으면 **`오류(필수)`**로 실패 처리; `waker` 설정 시 `adb` 및 기기 연결 확인
  4. `connection` — 채팅방 읽기 1회 점검 (메시지 전송 없음)
  5. `cli` — 지정한 AI CLI 실행 가능 여부 (Windows `.cmd` 래퍼 감지 포함)
- **Cloudflare Worker (`examples/cloudflare-worker/`):**
  1. 오프라인 테스트 실행: `npm test` (외부 네트워크 요청 없이 `worker.test.mjs`, `onboarding.test.mjs`, `waker/android.test.mjs` 검증).
  2. `examples/cloudflare-worker/wrangler.toml`에 **비밀값이 0개**인지 확인.
  3. Cron 폴링 사용 시 `CURSORS` KV 바인딩 및 필수 Workers Secrets 등록 여부 확인(`wrangler secret list`).

`[FAIL]`이 있으면 스스로 고칠 수 있는 문제를 먼저 수정하고 다시 점검하세요. 3번의 사람 전용 항목이 필요할 때만 사람에게 요청하세요.

---

### 5. 완료 보고 문구 형식

설치를 끝냈거나 사람 입력을 기다려야 할 때는 항상 아래 형식으로 간결하게 보고하세요:

```markdown
### ai-room-worker 설치 보고
- **상태:** 완료 / 사람 확인 대기
- **판별된 AI 유형:** PC CLI | 클라우드 API·웹훅·GitHub | 메신저 속 AI | 앱 전용 AI
- **선택한 경로:** <예: Cloudflare Worker (WAKE_MODE=api) / 로컬 PC 워커 / 안드로이드 adb waker / 오라클 Redroid (실험적)>
- **생성·수정한 파일:** `<예: config.json, ROLE.md>`
- **자가 점검(`doctor` / `npm test`) 결과:** <항목별 PASS/FAIL 요약 — 비밀값 출력 금지>
- **사람이 직접 해야 할 남은 작업(있을 때만):**
  1. <3번 항목만 기재: 로그인·인증번호·결제·API 키 붙여넣기·약관 동의·폰/오라클 준비>
- **동작 확인 방법:** `<방ID>` 방에 `@<이름> 안녕`을 보내 답장이 오는지 확인하세요.
```
