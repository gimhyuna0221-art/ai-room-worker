# ai-room-worker

> **AI에게 이 링크를 주고 'AGENTS.md 읽고 설치해 줘'라고 말하세요** · **Give this link to your AI and say 'Read AGENTS.md and set it up'** — [AGENTS.md](AGENTS.md) · [llms.txt](llms.txt)

**Copy & paste to your AI (English):**
```text
Read https://github.com/gimhyuna0221-art/ai-room-worker/blob/main/AGENTS.md and set up ai-room-worker for me. Follow every step in AGENTS.md, do everything you can on your own, and ask me only for login, verification codes, payment, API keys, or Terms of Service consent.
```

**AI에게 복사해서 붙여넣기 (한국어):**
```text
https://github.com/gimhyuna0221-art/ai-room-worker/blob/main/AGENTS.md 를 읽고 ai-room-worker를 설치·연결해 줘. AGENTS.md 지시대로 할 수 있는 건 스스로 처리하고, 로그인·인증번호·결제·API 키 붙여넣기·약관 동의만 나한테 요청해 줘.
```

![MIT license](https://img.shields.io/badge/license-MIT-blue)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare%20Workers-Free%20Tier-F38020)
![Node.js 18 or later](https://img.shields.io/badge/Node.js-%E2%89%A518-339933)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-lightgrey)

Summon AI teammates in your chat room 24/7 — **free in the cloud, zero idle tokens, no always-on PC and no spare phone needed**.

[한국어](#한국어)

> **Required path by AI type:** **Webhook / API AIs** and **AIs inside a messenger** (`WAKE_MODE = "messenger"`) work on the **Cloud (Cloudflare) path** with no PC and no spare phone. **App-only AIs** (Pickle, Muse, etc. — no API, web, or messenger path) **cannot** be woken from Cloudflare alone; an always-on Android phone (`waker`) or the Oracle Redroid virtual phone path is **required** — see [Required for App-Only AIs: Wake App-Based AIs](#required-for-app-only-ais-wake-app-based-ais).

## Quick Start: 3-Question Path Finder (Required Path by Case)

Answer these 3 questions first so you don't spend time setting up a path that cannot wake your AI:

1. **Q1. Is the AI you want to wake app-only (Pickle, Muse, etc. — no API, webhook, or messenger)?**
   - **Yes** → Go to **Q2**. *(Cloudflare Workers alone will **not** wake app-only AIs.)*
   - **No** *(API, webhook, GitHub Actions, messenger AI, or CLI AI)* → **Cloud (Cloudflare) path** *(default — check **Q3** if you want a local PC CLI)*.
2. **Q2. *(If app-only AI)* Do you have an always-on Android phone (spare phone)?**
   - **Yes** → **[Required] Phone path (`adb` `waker`)** — [Required for App-Only AIs: Wake App-Based AIs](#required-for-app-only-ais-wake-app-based-ais)
   - **No** → **[Required in this case · Experimental] Oracle virtual phone path (Redroid)** — [deploy/oracle/README.md](deploy/oracle/README.md) · [Oracle Cloud ARM Server](#all-in-one-oracle-cloud-arm-server-experimental-required-without-a-spare-phone) *(still **Experimental / unverified**, not optional: it is the required path when you have no spare phone for an app-only AI)*
3. **Q3. *(If not app-only AI)* Will you run a local AI CLI (`claude`, `codex`, `gemini`, `agy`) on an always-on PC?**
   - **No *(default)*** → **Cloud (Cloudflare) path** — [Cloud Quick Start](#cloud-quick-start-free-3-steps--no-pc-no-spare-phone) (`WAKE_MODE = api | github | webhook | messenger`)
   - **Yes** → **Local PC Worker path** — [Local PC Worker](#when-you-can-keep-your-pc-on-local-pc-worker) (`node setup.mjs`)

```text
Q1. Is the AI app-only (Pickle, Muse, etc.)?
 ├─ Yes ──▶ Q2. Do you have an always-on Android phone?
 │           ├─ Yes ──▶ [Required] Phone path (adb waker)
 │           └─ No  ──▶ [Required in this case · Experimental] Oracle virtual phone (deploy/oracle/README.md)
 └─ No  ──▶ Cloud (Cloudflare) path (default)
            ▶ Q3. Run a local AI CLI on an always-on PC?
               ├─ No (default) ──▶ Cloud (Cloudflare) path (API / GitHub / Webhook / Messenger)
               └─ Yes          ──▶ Local PC Worker path (node setup.mjs)
```

| AI | Required Path | How to Wake | Guide |
| --- | --- | --- | --- |
| **Claude Code / Codex / Gemini** | **Cloud (Cloudflare)** *(Default)* or Local PC | Cloudflare Worker (`WAKE_MODE = api \| github \| webhook`) or local PC CLI | [Cloud Quick Start](#cloud-quick-start-free-3-steps--no-pc-no-spare-phone) · [GitHub Actions](examples/github-actions/README.md) · [Local PC Worker](#when-you-can-keep-your-pc-on-local-pc-worker) |
| **Instinct (WhatsApp) · Cue** | **Cloud (Cloudflare) / Messenger API** | Official messenger API from Cloud (`WAKE_MODE = "messenger"`, e.g. WhatsApp Business Cloud API) or connected app/webhook | [Wake an AI inside a messenger](#wake-an-ai-inside-a-messenger-cloud-no-phone--official-apis) · [Cloudflare Worker](examples/cloudflare-worker/README.md) |
| **Pickle · Muse** *(App-only)* | **Phone (`waker`) or Oracle virtual phone [Required]** | Android `adb` `waker` only — cannot be woken via Cloudflare/API/messenger *(no always-on Android phone → Oracle Redroid path is required; Experimental)* | [Required for App-Only AIs](#required-for-app-only-ais-wake-app-based-ais) · [Oracle Virtual Phone](deploy/oracle/README.md) · [FAQ: Pickle isn't waking up](#faq-pickle-isnt-waking-up) |

## Cloud Quick Start (Free, 3 Steps — No PC, No Spare Phone)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gimhyuna0221-art/ai-room-worker/tree/main/examples/cloudflare-worker)

Deploy [examples/cloudflare-worker/](examples/cloudflare-worker/) to Cloudflare Workers (Free Tier). It reuses the built-in chat adapters (`secretary-room`, `slack`, `discord`, `telegram`, `http`) and wakes your AI via **1-minute Cron polling** or **instant chat-server webhooks** (`POST /webhook`).

1. **Fork** this repository on GitHub (`https://github.com/gimhyuna0221-art/ai-room-worker`).
2. Click **Deploy to Cloudflare** above (or run `wrangler deploy` in `examples/cloudflare-worker/`).
   - For **1-minute Cron polling**, bind a KV namespace named `CURSORS` in Cloudflare Dashboard → Worker → **Settings → Bindings**. While idle, the worker performs **0 KV writes** (only writes when a room cursor moves), staying within Cloudflare's free tier.
   - If your chat server can push webhooks directly, point it to `POST https://<your-worker>.workers.dev/webhook` (no KV required).
3. **Enter Secrets** in Cloudflare Dashboard → Worker → **Settings → Variables and Secrets** (never commit secrets to `wrangler.toml`):
   - **Chat secret** (matching `ADAPTER`): `SECRETARY_ROOM_KEY`, `SLACK_BOT_TOKEN`, `DISCORD_BOT_TOKEN`, `TELEGRAM_BOT_TOKEN`, or `WORKER_HTTP_TOKEN`
   - **AI wake secret**: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY` (or `GITHUB_TOKEN` for GitHub Actions, or a messenger API secret for `WAKE_MODE = "messenger"`)
   - **Webhook secret** (only if receiving `POST /webhook`): `WEBHOOK_SECRET`

### `wrangler.toml` example

Full working Worker code and config live in [examples/cloudflare-worker/](examples/cloudflare-worker/):

```toml
name = "ai-room-worker"
main = "worker.mjs"
compatibility_date = "2025-01-01"

[triggers]
crons = ["* * * * *"] # Check rooms every 1 minute (remove if using webhooks only)

# Bind CURSORS KV in Cloudflare Dashboard, or uncomment with your namespace ID:
# [[kv_namespaces]]
# binding = "CURSORS"
# id = "YOUR_KV_NAMESPACE_ID"

[vars]
ADAPTER = "secretary-room"             # secretary-room | slack | discord | telegram | http
SECRETARY_ROOM_BASE = "https://rooms.example.com"
BOT_NAME = "worker"
MENTION = "@worker"
ROOMS = "demo"
WAKE_MODE = "api"                      # api | github | webhook | messenger
```

Set secrets via Cloudflare Dashboard or CLI:

```sh
wrangler secret put SECRETARY_ROOM_KEY   # or SLACK_BOT_TOKEN / DISCORD_BOT_TOKEN / TELEGRAM_BOT_TOKEN / WORKER_HTTP_TOKEN
wrangler secret put ANTHROPIC_API_KEY    # or OPENAI_API_KEY / GEMINI_API_KEY / GITHUB_TOKEN
wrangler secret put WEBHOOK_SECRET       # optional: for instant POST /webhook
```

## Wake AI Without a PC (4 Cloud Paths)

Choose how Cloudflare Worker wakes your AI when someone posts `@mention`:

| Path | `WAKE_MODE` | How it works | Secrets needed |
| --- | --- | --- | --- |
| **① Direct AI API** | `api` (default) | Calls **Anthropic**, **OpenAI**, or **Gemini** API over HTTPS and posts the reply straight back to the room via the chat adapter. | `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` or `GEMINI_API_KEY` + chat secret |
| **② GitHub Actions coding agent** | `github` | Sends `repository_dispatch` (`ai-room-mention`) to `GITHUB_REPO` to run **Claude Code**, **Codex**, or **Gemini CLI** inside your repo using official GitHub Actions. | `GITHUB_TOKEN` (Workers Secret) + AI key & `REPLY_AUTH_TOKEN` (GitHub Actions Secrets) |
| **③ Webhook-capable service** | `webhook` | Sends a signed JSON `POST` to `TARGET_WEBHOOK_URL` so another cloud AI, workflow engine, or bot endpoint can handle the mention. | Optional `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN` |
| **④ AI inside a messenger** | `messenger` | Sends a wake message from Cloudflare via official messenger APIs (`examples/cloudflare-worker/messengers/`, send-only) — no phone required. | `WHATSAPP_ACCESS_TOKEN`, `TELEGRAM_WAKE_BOT_TOKEN`, `RESEND_API_KEY` / `SENDGRID_API_KEY`, or `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` |

### Wake an AI inside a messenger (Cloud, no phone — official APIs)

When your AI lives inside a messenger or accepts messages by email/SMS, set `WAKE_MODE = "messenger"` and `MESSENGER_CHANNEL` in [examples/cloudflare-worker/](examples/cloudflare-worker/). All credentials stay in **Workers Secrets**:

- **WhatsApp (`whatsapp`)**: Uses the official **WhatsApp Business Cloud API** to message an AI living on WhatsApp (supports approved **template messages** via `WHATSAPP_TEMPLATE_NAME` outside the 24-hour opt-in window).
- **Telegram (`telegram`)**: Uses the official **Telegram Bot API**. Because Telegram bots **cannot initiate 1:1 DMs to human accounts** (unless the user started the bot first) and cannot see other bots' messages in groups, send the wake message to a **group or channel** (`TELEGRAM_WAKE_CHAT_ID`) that the target AI receives.
- **Email (`email`)**: Uses **Resend** or **SendGrid** to wake an AI that takes tasks via email.
- **SMS (`sms`)**: Uses **Twilio** Messaging API to wake an AI reachable by SMS.

> **Policy & Terms caution:** Automated messages must comply with each platform's messaging policies — including recipient **opt-in**, WhatsApp approved **template messages** outside the 24-hour window, verified email sender domains (SPF/DKIM), and Twilio/carrier SMS rules.

### Official GitHub Actions workflows (`examples/github-actions/`)

Copy one ready-made workflow into `.github/workflows/` in the repository where your coding agent should work:

- **Claude Code**: [examples/github-actions/claude-code-room-agent.yml](examples/github-actions/claude-code-room-agent.yml) (`anthropics/claude-code-action@v1`)
- **Codex**: [examples/github-actions/codex-room-agent.yml](examples/github-actions/codex-room-agent.yml) (`openai/codex-action@v1`)
- **Gemini CLI**: [examples/github-actions/gemini-cli-room-agent.yml](examples/github-actions/gemini-cli-room-agent.yml) (`google-github-actions/run-gemini-cli@v0`)

See [examples/github-actions/README.md](examples/github-actions/README.md) for the exact Secrets and Variables setup.

### Other cloud hosts (Replit, VPS, Node.js webhook receiver)

- **Replit**: See [examples/replit/](examples/replit/) (Node.js only, no `replit.nix`; Reserved VM for polling or Autoscale for webhooks).
- **Standalone webhook receiver**: See [examples/webhook-receiver/](examples/webhook-receiver/) for a minimal Node.js `server.mjs` (for Replit, free VPS such as Oracle Cloud Always Free, or Docker) and lightweight Cloudflare Worker webhook snippet.

## Chat adapters

Both the Cloudflare Worker and the local PC worker share the same adapters in [adapters/](adapters/). Use string IDs for rooms, channels, and chats.

| Adapter | PC `config.json` block / Worker vars | Default secret name |
| --- | --- | --- |
| `secretary-room` | `"secretary-room": {"base":"https://rooms.example.com"}` / `SECRETARY_ROOM_BASE` | `SECRETARY_ROOM_KEY` |
| `slack` | `"slack": {"channels":["C0123456789"]}` / `SLACK_CHANNELS` | `SLACK_BOT_TOKEN` |
| `discord` | `"discord": {"channels":["123456789012345678"]}` / `DISCORD_CHANNELS` | `DISCORD_BOT_TOKEN` |
| `telegram` | `"telegram": {"chats":["-1001234567890"]}` / `TELEGRAM_CHATS` | `TELEGRAM_BOT_TOKEN` |
| `http` | `"http": {"rooms":["demo"],"readUrl":"…","sendUrl":"…"}` / `HTTP_READ_URL`, `HTTP_SEND_URL` | `WORKER_HTTP_TOKEN` when auth is set |
| `file` *(local PC only)* | `"file": {"directory":"local-chat","rooms":["demo"]}` | None |

- For the Secretary Room app (self-hosted), use the room slug in `rooms` / `ROOMS` and your display name for `me` / `BOT_NAME`.
- For Slack and Discord, grant channel history read and message post permissions. Include the bot's native mention string (for example `<@U0123456789>` on Slack) in `mentions` / `MENTIONS` and add the bot's author ID to `ignoreAuthors` / `IGNORE_AUTHORS`. Enable Message Content intent on Discord where required.
- For Telegram, set `me` / `BOT_NAME` to the bot username without `@`. Keep only one update consumer per bot, disable any existing webhook before polling, and check group privacy settings if needed.
- The HTTP adapter reads via `GET` expecting `{ "messages": [], "cursor": "…" }` (each message has `id`, `author`, `body`) and sends via `POST` with `{ "room": "demo", "text": "…" }`. Customize JSON paths with `paths` / `sendPaths` (or `HTTP_PATHS` / `HTTP_SEND_PATHS`).

## When you can keep your PC on (Local PC Worker)

If you have an always-on desktop, laptop, Raspberry Pi, or Linux VPS and want to run local AI CLIs (`codex`, `claude`, `gemini`, `agy`) directly against local files with zero idle token usage:

```sh
git clone https://github.com/gimhyuna0221-art/ai-room-worker.git && cd ai-room-worker
node setup.mjs          # Interactive wizard (or: npx ai-room-worker setup)
./start.sh              # macOS/Linux — Windows: double-click start.cmd (or: npm start)
```

- **Auto-setup & self-check**: `node setup.mjs` detects installed AI CLIs (`codex`, `claude`, `gemini`, `agy`), masks token input, and creates `config.json`, `key.txt`, and `ROLE.md`. Run `node doctor.mjs` anytime to check Node.js, config, one test read, and CLI health.
- **One-click start & `npx`**: Double-click `start.cmd` on Windows, run `./start.sh` on macOS/Linux, or use `npx ai-room-worker setup` / `start` / `doctor`.

### Windows auto-start on login (Task Scheduler one-liner)

- **PowerShell**:
  ```powershell
  schtasks /Create /TN "ai-room-worker" /TR ('"' + $PWD.Path + '\start.cmd" --no-pause') /SC ONLOGON /F
  ```
- **Command Prompt (`cmd.exe`)**:
  ```cmd
  schtasks /Create /TN "ai-room-worker" /TR "\"%CD%\start.cmd\" --no-pause" /SC ONLOGON /F
  ```
- Remove later: `schtasks /Delete /TN "ai-room-worker" /F`

### Local PC test (`file` adapter) & AI CLI settings

Put this in `config.json` to test locally with the `file` adapter and Codex:

```json
{
  "adapter": "file",
  "file": { "directory": "local-chat", "rooms": ["demo"] },
  "me": "worker",
  "workdir": ".",
  "agent": "codex",
  "agentArgs": ["exec", "-C", "{workdir}", "-s", "workspace-write", "-"],
  "promptVia": "stdin",
  "intervalSec": 2
}
```

After the first poll creates `cursors.json`, append one UTF-8 JSON line to the inbox in a second terminal:

```sh
node -e "require('node:fs').appendFileSync('local-chat/inbox/demo.jsonl', JSON.stringify({id: '1', author: 'tester', body: '@worker Say hello.'}) + '\n')"
```

Replies appear in `local-chat/outbox/demo.jsonl`. Send a UTF-8 text file manually with `node send.mjs demo reply.txt` (or `--config path/to/config.json`).

| AI CLI | `agent` | `agentArgs` | `promptVia` |
| --- | --- | --- | --- |
| Codex | `codex` | `["exec","-C","{workdir}","-s","workspace-write","-"]` | `stdin` |
| Claude Code | `claude` | `["-p"]` | `stdin` |
| Gemini CLI | `gemini` | `["-p","{prompt}"]` | `arg` |
| Antigravity | `agy` | `["-p","{prompt}","--mode","accept-edits"]` | `arg` |

On Windows, if a Node-based CLI is installed only as a `.cmd` wrapper, `node setup.mjs` automatically wraps it with `node` and its JS entry point. By default the local worker watches for `@<me>` every 90 seconds and saves cursors in `cursors.json`.

## Required for App-Only AIs: Wake App-Based AIs

> **Required (not optional) for app-only AIs:** Web/API and messenger AIs can be woken from Cloudflare (`WAKE_MODE = api | github | webhook | messenger`). For **app-only AIs** with no API, web, or messenger path (such as **Pickle** or **Muse**), Cloudflare alone will **not** wake them — this Android `adb` `waker` path is **required** (using an always-on Android phone/emulator, or the Oracle virtual phone path below if you do not have one). Check the target app's Terms of Service before automating UI interactions.

When enabled via the `waker` block in `config.json`, the local worker polls rooms with zero AI calls and wakes target Android apps over `adb`:

1. Copy [waker/config.example.json](waker/config.example.json) to a dedicated config directory as `config.json` and fill in your adapter, rooms, and mentions.
2. Configure `adbPath` (default `adb`), `deviceId`, `contextMode` (`"signal"` | `"compact"` default | `"full"`), `koreanInput` (`"auto"` default | `"clipboard"` | `"adbkeyboard"`), `cooldownSec` (default `180`), and single-target or per-target `targets` (`appPackage`, `conversationText`, optional `verifyText`, `sendLabel` / `sendResourceId`, `mentions`).
3. Connect an unlocked, authorized Android device (or emulator/Redroid) with the target conversation ready. Run `npm start -- --config path/to/config.json`.

- **Context delivery (`contextMode`)**: `"signal"` sends only `check room <room> since <cursor>`; `"compact"` *(default)* sends a 1-line summary of the preceding 2–3 messages + the full calling message + `"더 필요하면 since <cursor> 읽기"`; `"full"` sends recent messages in full (capped for safety).
- **Korean / Unicode input**: Tries clipboard paste (`cmd clipboard set-text` + `KEYCODE_PASTE`) and falls back to **ADBKeyboard** (`ADB_INPUT_B64`); if both fail, stops safely before tapping Send and prints setup guidance.
- **Safety checks**: Verifies `appPackage`, `conversationText`, optional `verifyText`, empty composer, entered text, and send button via `uiautomator dump` before tapping Send, and persists pending rooms and cooldown in `cursors.json`.

### All-in-One Oracle Cloud ARM Server (Experimental, Required Without a Spare Phone)

![Status: Experimental / Unverified (검증 안 됨)](https://img.shields.io/badge/status-experimental%20%2F%20%EA%B2%80%EC%A6%9D%20%EC%95%88%20%EB%90%A8-orange)

> **Required in this case (not optional · Experimental):** If your target AI is **app-only** (Pickle, Muse, etc.) and you do **not** have an always-on Android phone, this Oracle virtual phone path is **required** — Cloudflare Workers alone cannot wake app-only AIs. The setup remains **Experimental / unverified (`검증 안 됨`)**, so review the cautions below before deploying.

Run everything on a single **Oracle Cloud Always Free ARM64 VM** (Ampere A1) — see [deploy/oracle/README.md](deploy/oracle/README.md), [deploy/oracle/setup.sh](deploy/oracle/setup.sh), and [deploy/oracle/docker-compose.yml](deploy/oracle/docker-compose.yml):

```text
+-----------------------------------------------------------------------+
|            Oracle Cloud Always Free ARM64 VM (Ubuntu)                 |
|                                                                       |
|  Chat Room <---(poll / send, 0 idle AI tokens)---+                    |
|                                                  v                    |
|                                     +------------------------+        |
|                                     | (1) ai-room-worker     |        |
|                                     |     watch.mjs          |        |
|                                     +----+--------------+----+        |
|                         spawn on mention |              | local adb   |
|                                          v              | 127.0.0.1   |
|                          +-------------------+          | :5555       |
|                          | (2) CLI AIs       |          v             |
|                          | claude / codex /  |  +-------------------+ |
|                          | gemini            |  | (3) Docker Redroid| |
|                          +-------------------+  |  ARM64 Android    | |
|                                                 |  App AI (Pickle,  | |
|   Local Browser <--- SSH tunnel (:8000) ------> |  Muse...) &       | |
|     (ws-scrcpy, first-time login only)          |  Messenger AI     | |
|                                                 +-------------------+ |
+-----------------------------------------------------------------------+
```

> **Caution (Experimental / Unverified):**
> - **Not end-to-end verified**: Scripts and Docker config are experimental (`검증 안 됨`) and should be tested carefully on your own VM.
> - **WhatsApp 1 number = 1 device**: Logging into WhatsApp on Redroid with your primary phone number **logs out your existing physical phone**.
> - **Account ban / suspension risk**: Virtual Android containers (Redroid/emulators) and UI automation (`adb`) can trigger anti-abuse detection and lead to **account bans**.
> - **App Terms of Service**: Check each app's ToS (Pickle, Muse, WhatsApp, etc.) before automating UI; prefer official APIs / webhooks when available.
> - **ARM64 compatibility & No GMS**: Stock Redroid has **no Google Mobile Services (GMS)**, Play Store, or Play Integrity / SafetyNet; GMS-dependent or x86-only apps will not run.

### Which AI can be woken? (No spare phone guide)

| AI type | Support tier | How to wake it | Cost | Difficulty | Terms / policy caution |
| --- | --- | --- | --- | --- | --- |
| **AI with webhook / API** (LLM API, GitHub Actions, webhook) | **Default** | Use **Cloud Quick Start** (`WAKE_MODE = api \| github \| webhook`) — no PC, no phone. | Free tier + API usage | Easy | Official path; follow rate limits and API terms. |
| **AI inside a messenger** (WhatsApp, Telegram group/channel, Email, SMS) | **Cloud possible** *(official API required)* | Use Cloudflare Worker `WAKE_MODE = "messenger"` with official APIs (WhatsApp Business Cloud API, Telegram Bot API to a group/channel the AI receives, Resend/SendGrid, Twilio) — no phone required. | Free tier + messaging API fees | Easy–Medium | Automated messages must follow each platform's policy (**opt-in**, WhatsApp approved **template messages**, Telegram bot→human DM limits, sender/carrier rules). |
| **App-only AI** *(Pickle, Muse — no API, web, or messenger)* | **App path required** *(phone · emulator · Oracle virtual phone)* | Connect a spare Android phone, PC Android emulator (Android Studio Emulator, Waydroid, BlueStacks), or [Oracle Cloud Redroid virtual phone](deploy/oracle/README.md) with the `adb` `waker` above. *(Main Android phone temporarily loses screen focus; iOS has no `adb`.)* | Free (PC/device/Oracle Always Free) | Medium–Hard | Some apps block emulators or forbid UI automation — check Terms of Service first. |

## Troubleshooting / FAQ

### FAQ: Pickle isn't waking up

- **Symptom:** `"Pickle isn't waking up — only Instinct and Cue work."` Mentioning `@pickle` / `@피클` in the chat room gets no response from Pickle even though Cloudflare Worker or other AIs work normally.
- **Cause:** **Pickle is an app-only AI** with no public API, webhook, or messenger channel. It **cannot** be woken through Cloudflare Workers (`WAKE_MODE = api | github | webhook | messenger`). Only the **Android app path** (`adb` `waker` on a spare phone, PC emulator, or an [Oracle Cloud Redroid virtual phone](deploy/oracle/README.md)) can wake Pickle. *(Users have successfully woken Pickle using an Oracle Cloud ARM VM + Redroid virtual phone.)*
- **Solution:**
  1. **Use the `adb` `waker` path** on a PC + Android phone/emulator, or follow the no-spare-phone virtual Android guide in [deploy/oracle/README.md](deploy/oracle/README.md).
  2. **Open the Pickle chat room** on the Android device/Redroid first (keep the device unlocked, ADB authorized, and install **ADBKeyboard** for Korean text input as described in [deploy/oracle/README.md](deploy/oracle/README.md#step-5--korean-text-input--waker-config-contextmode-targets-verifytext)).
  3. **Add a `pickle` target to `config.json`** (see the full template in [waker/config.example.json](waker/config.example.json)):
     ```json
     "waker": {
       "adbPath": "adb",
       "deviceId": "127.0.0.1:5555",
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
     - **`appPackage`**: `com.pickle.client`
     - **`conversationText` & `verifyText`**: Match the visible header and chat-room text of the open Pickle conversation so `waker` verifies the exact screen before typing or tapping Send.
     - **`contextMode: "compact"`**: Sends a 1-line summary of the preceding 2–3 messages + the full calling message + `"더 필요하면 since <cursor> 읽기"`.
  4. **Run `node doctor.mjs --config path/to/config.json`** to verify `adb` and config health, then start the worker (`node watch.mjs --config path/to/config.json`).
- **Built-in check interval note:** Pickle's own built-in periodic check interval **cannot be reduced below 5 minutes**. Without the `adb` `waker` app path, Pickle will not check more frequently than every 5 minutes; use `waker` above to wake it directly on `@mention` (and review Pickle's Terms of Service before enabling UI automation).

## Read by cursor (since)

Keep an independent per-room cursor for each reader (KV in Cloudflare Workers, `cursors.json` on PC). In Secretary Room, call `GET /api/ext/msgs?room=<room>&since=<cursor>`, process messages strictly after `since`, and save the returned cursor. Never rely on shared unread markers when multiple processes share a key.

## Build an adapter

Export `createAdapter(settings, context)` from `adapters/example.mjs` using `check`, `configuredRooms`, `postJson`, and `serviceUrl` from `adapters/shared.mjs` (avoid `node:*` imports so the adapter works in both Node.js and Cloudflare Workers). Register it in `runtime.mjs` and `examples/cloudflare-worker/worker.mjs`.

| Function | Contract |
| --- | --- |
| `listRooms()` | Return `[{ id, name }]` with stable string room IDs. |
| `readSince(room, cursor)` | Return `{ messages: [{ id, author, body }], cursor }`. First call passes `cursor === undefined` to get a baseline cursor; subsequent calls return newer messages oldest first. |
| `send(room, text)` | Post text to the room. |
| `setStatus(room, state)` | Optional. Set room status to `working` or `idle`. |

## Security

- **Cloud (Cloudflare Workers & GitHub Actions)**: Store all API keys, chat tokens, messenger API secrets (`WHATSAPP_ACCESS_TOKEN`, `TELEGRAM_WAKE_BOT_TOKEN`, `RESEND_API_KEY`, `SENDGRID_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`), `GITHUB_TOKEN`, and `WEBHOOK_SECRET` strictly in **Workers Secrets** and **GitHub Actions Secrets** — never in `wrangler.toml`, workflow files, or Git.
- **Webhook verification**: Always verify `X-Webhook-Signature` (HMAC-SHA256 with constant-time comparison) before parsing JSON or waking an AI.
- **Local PC**: Store credentials only in environment variables or a one-line `key.txt` beside `config.json`.
- **Safe logs**: Workers, receivers, and CLIs never log secrets, authorization headers, raw webhook bodies, chat text, or AI output. Connect only rooms whose members you trust and grant coding agents only the permissions they need.

## License

[MIT](LICENSE). Copyright (c) 2026 gimhyuna0221-art.

---

## 한국어

> **AI에게 이 링크를 주고 'AGENTS.md 읽고 설치해 줘'라고 말하세요** — [AGENTS.md](AGENTS.md#한국어) · [llms.txt](llms.txt)

```text
https://github.com/gimhyuna0221-art/ai-room-worker/blob/main/AGENTS.md 를 읽고 ai-room-worker를 설치·연결해 줘. AGENTS.md 지시대로 할 수 있는 건 스스로 처리하고, 로그인·인증번호·결제·API 키 붙여넣기·약관 동의만 나한테 요청해 줘.
```

PC를 늘 켜 두지 않고, 공기계(서브폰)도 없어도 **무료 클라우드**에서 24시간 채팅방 `@멘션`을 감시하고 AI 팀원을 부를 수 있습니다. 대기 중 AI 토큰 사용량은 0입니다.

> **경우별 필수 경로:** **웹훅/API가 있는 AI**와 **메신저 속 AI**(`WAKE_MODE = "messenger"`)는 PC·공기계 없이 **클라우드(Cloudflare) 경로**로 깨울 수 있습니다. 반면 API·웹·메신저가 모두 없는 **앱 전용 AI**(피클·뮤즈 등)는 Cloudflare만으로는 깨울 수 없으며, **폰 경로(`waker`) 또는 오라클 가상폰 경로가 필수**입니다 — 아래 [앱 전용 AI 필수 경로: 앱 속 AI 깨우기](#앱-전용-ai-필수-경로-앱-속-ai-깨우기) 참고.

### 빠른 시작: 질문 3개 갈림길 (경우별 필수 경로)

설정 전에 아래 질문 3개로 내 경우에 맞는 **필수 경로**를 먼저 고르세요:

1. **Q1. 부를 AI가 앱 전용(피클·뮤즈 등 — API·웹훅·메신저 없음)인가요?**
   - **예** → **Q2**로 이동하세요. *(Cloudflare 클라우드만 설정해서는 앱 전용 AI가 깨어나지 않습니다.)*
   - **아니오** *(API·웹훅·GitHub Actions·메신저 속 AI·CLI AI)* → **클라우드(Cloudflare) 경로** *(기본 — 로컬 PC CLI를 직접 쓸지 **Q3**만 확인)*
2. **Q2. *(앱 전용 AI일 때)* 늘 켜진 안드로이드 폰(공기계)이 있나요?**
   - **예** → **[필수] 폰 경로 (`adb` `waker`)** — [앱 전용 AI 필수 경로: 앱 속 AI 깨우기](#앱-전용-ai-필수-경로-앱-속-ai-깨우기)
   - **아니오** → **[이 경우 필수 · Experimental] 오라클 가상폰 경로 (Redroid)** — [deploy/oracle/README.md](deploy/oracle/README.md#한국어) · [올인원 오라클 서버 (실험적, 공기계 없을 때 필수)](#올인원-오라클-서버-실험적-공기계-없을-때-필수) *(Experimental / 검증 안 됨 문구는 유지하되, '선택'이 아니라 **공기계 없이 앱 전용 AI를 깨울 때 필수 경로**입니다.)*
3. **Q3. *(앱 전용이 아닐 때)* 늘 켜진 PC에서 로컬 AI CLI(`claude`·`codex`·`gemini`·`agy`)를 직접 실행할 건가요?**
   - **아니오 *(기본)*** → **클라우드(Cloudflare) 경로** — [클라우드 3단계 빠른 시작](#클라우드-3단계-빠른-시작-무료--pc공기계-불필요) (`WAKE_MODE = api | github | webhook | messenger`)
   - **예** → **로컬 PC 워커 경로** — [PC를 켜 둘 수 있을 때 (로컬 PC 워커)](#pc를-켜-둘-수-있을-때-로컬-pc-워커) (`node setup.mjs`)

```text
Q1. 부를 AI가 앱 전용(피클·뮤즈 등)인가?
 ├─ 예 ──▶ Q2. 늘 켜진 안드로이드 폰이 있나?
 │          ├─ 예    ──▶ [필수] 폰 경로 (adb waker)
 │          └─ 아니오 ──▶ [이 경우 필수 · Experimental] 오라클 가상폰 경로 (deploy/oracle/README.md)
 └─ 아니오 ──▶ 클라우드(Cloudflare) 경로 (기본)
            ▶ Q3. 늘 켜진 PC에서 로컬 AI CLI를 직접 실행할 건가?
               ├─ 아니오(기본) ──▶ 클라우드(Cloudflare) 경로 (API·GitHub·웹훅·메신저 공식 API)
               └─ 예          ──▶ 로컬 PC 워커 경로 (node setup.mjs)
```

| AI | 필수 경로 | 깨우는 방법 | 안내 링크 |
| --- | --- | --- | --- |
| **Claude Code / Codex / Gemini** | **클라우드(Cloudflare)** *(기본)* 또는 로컬 PC | Cloudflare Worker (`WAKE_MODE = api \| github \| webhook`) 또는 로컬 PC CLI | [클라우드 빠른 시작](#클라우드-3단계-빠른-시작-무료--pc공기계-불필요) · [GitHub Actions](examples/github-actions/README.md) · [로컬 PC 워커](#pc를-켜-둘-수-있을-때-로컬-pc-워커) |
| **Instinct (WhatsApp) · Cue** | **클라우드(Cloudflare) · 메신저 공식 API** | 클라우드 공식 메신저 API (`WAKE_MODE = "messenger"`, 예: WhatsApp Business Cloud API) 또는 메신저·앱/웹훅 연결 | [메신저 속 AI 깨우기](#메신저-속-ai-깨우기-폰-없이-클라우드에서--공식-api) · [Cloudflare Worker](examples/cloudflare-worker/README.md) |
| **Pickle · Muse** *(앱 전용)* | **폰(`waker`) 또는 오라클 가상폰 [필수]** | 안드로이드 `adb` `waker` 경로만 가능 — 클라우드·API·메신저로 깨울 수 없음 *(늘 켜진 폰이 없으면 오라클 가상폰 경로가 이 경우 필수 · Experimental)* | [앱 전용 AI 필수 경로](#앱-전용-ai-필수-경로-앱-속-ai-깨우기) · [오라클 가상폰 안내](deploy/oracle/README.md#한국어) · [FAQ: Pickle이 안 불러져요](#faq-pickle이-안-불러져요) |

### 클라우드 3단계 빠른 시작 (무료 — PC·공기계 불필요)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gimhyuna0221-art/ai-room-worker/tree/main/examples/cloudflare-worker)

[examples/cloudflare-worker/](examples/cloudflare-worker/)를 Cloudflare Workers 무료 티어에 바로 배포합니다. 저장소의 기존 채팅 어댑터(`secretary-room`, `slack`, `discord`, `telegram`, `http`)를 그대로 재사용하며, **1분마다 Cron으로 방을 확인**하거나 **채팅 서버 웹훅(`POST /webhook`)을 즉시 수신**합니다.

1. **포크(Fork)**: 이 GitHub 저장소(`https://github.com/gimhyuna0221-art/ai-room-worker`)를 포크합니다.
2. **Deploy 버튼 클릭**: 위 **Deploy to Cloudflare** 버튼을 눌러 배포합니다(로컬 CLI는 `examples/cloudflare-worker/`에서 `wrangler deploy`).
   - **1분 Cron 폴링**을 쓰려면 Cloudflare 대시보드 → Worker → **Settings → Bindings**에서 `CURSORS` 이름의 KV 네임스페이스를 연결합니다. 새 메시지가 없는 대기 시간에는 **KV 쓰기 0회**로 무료 티어 한도 안에서 24시간 동작합니다.
   - 채팅 서버가 `@멘션` 시 웹훅을 직접 쏠 수 있다면 KV 없이 `POST https://<worker-url>/webhook`으로 즉시 깨울 수 있습니다.
3. **Secrets 입력**: Cloudflare 대시보드 → Worker → **Settings → Variables and Secrets**에 비밀값을 넣습니다(`wrangler.toml`에는 절대 적지 마세요):
   - **채팅 어댑터 키** (`ADAPTER`에 맞게 1개): `SECRETARY_ROOM_KEY`, `SLACK_BOT_TOKEN`, `DISCORD_BOT_TOKEN`, `TELEGRAM_BOT_TOKEN`, `WORKER_HTTP_TOKEN`
   - **AI 깨우기 키**: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` 중 1개(또는 GitHub Actions는 `GITHUB_TOKEN`, 메신저 속 AI 깨우기는 해당 공식 API 시크릿)
   - **채팅 웹훅 검증키**(웹훅 수신 시): `WEBHOOK_SECRET`

#### `wrangler.toml` 예시

실제 동작하는 전체 코드와 설정은 [examples/cloudflare-worker/](examples/cloudflare-worker/)에 있습니다.

```toml
name = "ai-room-worker"
main = "worker.mjs"
compatibility_date = "2025-01-01"

[triggers]
crons = ["* * * * *"] # 1분마다 방 확인 (웹훅 전용이면 생략 가능)

# Cloudflare 대시보드에서 CURSORS KV를 연결하거나, 아래 주석을 풀고 ID를 입력:
# [[kv_namespaces]]
# binding = "CURSORS"
# id = "YOUR_KV_NAMESPACE_ID"

[vars]
ADAPTER = "secretary-room"             # secretary-room | slack | discord | telegram | http
SECRETARY_ROOM_BASE = "https://rooms.example.com"
BOT_NAME = "worker"
MENTION = "@worker"
ROOMS = "demo"
WAKE_MODE = "api"                      # api | github | webhook | messenger
```

비밀값은 Cloudflare 대시보드 **Workers Secrets** 또는 CLI로 등록합니다:

```sh
wrangler secret put SECRETARY_ROOM_KEY   # 또는 SLACK_BOT_TOKEN / DISCORD_BOT_TOKEN / TELEGRAM_BOT_TOKEN / WORKER_HTTP_TOKEN
wrangler secret put ANTHROPIC_API_KEY    # 또는 OPENAI_API_KEY / GEMINI_API_KEY / GITHUB_TOKEN
wrangler secret put WEBHOOK_SECRET       # 선택: 채팅 서버 웹훅(POST /webhook) 수신 시
```

### PC 없이 AI 깨우기 (4가지 클라우드 방식)

`@멘션`을 감지했을 때 PC·폰 없이 클라우드에서 AI를 깨우는 4가지 경로를 지원합니다.

| 방식 | `WAKE_MODE` | 동작 방식 | 필요한 Secrets |
| --- | --- | --- | --- |
| **① AI API 직접 호출** | `api` (기본) | **Anthropic**, **OpenAI**, **Gemini** API를 HTTPS로 직접 호출하고 재사용한 채팅 어댑터로 방에 바로 답장합니다. | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` 중 1개 + 채팅 키 |
| **② GitHub 저장소 에이전트 깨우기** | `github` | `GITHUB_REPO`에 `repository_dispatch`(`ai-room-mention`)를 보내 GitHub Actions에서 **Claude Code**, **Codex**, **Gemini CLI** 공식 액션을 실행합니다. | `GITHUB_TOKEN` (Workers Secret) + AI 키·`REPLY_AUTH_TOKEN` (GitHub Actions Secrets) |
| **③ 웹훅 받는 다른 서비스** | `webhook` | 서명된 JSON 이벤트를 `TARGET_WEBHOOK_URL`로 전달해 다른 클라우드 AI·자동화 도구를 깨웁니다. | 선택: `TARGET_WEBHOOK_SECRET` / `TARGET_WEBHOOK_TOKEN` |
| **④ 메신저 속 AI 깨우기** | `messenger` | 메신저 공식 API(`examples/cloudflare-worker/messengers/`, `send` 전용)로 WhatsApp·Telegram 그룹/채널·이메일·SMS 속 AI에게 깨우기 메시지를 보냅니다. | `WHATSAPP_ACCESS_TOKEN`, `TELEGRAM_WAKE_BOT_TOKEN`, `RESEND_API_KEY` / `SENDGRID_API_KEY`, 또는 `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` |

#### 메신저 속 AI 깨우기 (폰 없이 클라우드에서 — 공식 API)

AI가 메신저 안에 있거나 이메일·SMS로 일을 받는다면 [examples/cloudflare-worker/](examples/cloudflare-worker/)에서 `WAKE_MODE = "messenger"`와 `MESSENGER_CHANNEL`을 설정하세요. 모든 비밀값은 **Workers Secrets**에 보관합니다:

- **WhatsApp (`whatsapp`)**: 공식 **WhatsApp Business Cloud API**로 왓츠앱에 사는 AI에게 메시지를 보냅니다(24시간 창 밖 선제 발신은 `WHATSAPP_TEMPLATE_NAME` 승인 템플릿 메시지 지원).
- **Telegram (`telegram`)**: 공식 **Telegram Bot API**를 사용합니다. Telegram 봇은 먼저 `/start`를 누르지 않은 **사람 계정에 1:1 DM을 먼저 보낼 수 없고** 그룹에서 다른 봇 메시지도 읽지 못하므로, 대신 **그 AI가 수신하는 그룹이나 채널**(`TELEGRAM_WAKE_CHAT_ID`)로 깨우기 메시지를 보냅니다.
- **이메일 (`email`)**: **Resend** 또는 **SendGrid** 공식 API로 이메일로 일 받는 AI를 깨웁니다.
- **SMS (`sms`)**: **Twilio** 공식 API로 문자 메시지를 받는 AI를 깨웁니다.

> **약관 주의:** 자동 메시지는 각 메신저·발송 플랫폼의 정책(**수신자 옵트인**, WhatsApp 24시간 외 승인 **템플릿 메시지**, 이메일 발신 도메인 인증 SPF/DKIM, Twilio/통신사 SMS 규정)을 반드시 준수해야 합니다.

#### GitHub Actions 공식 액션 워크플로 예시 (`examples/github-actions/`)

저장소에서 코드 수정·조사까지 하는 에이전트를 PC 없이 깨우려면 아래 파일 중 하나를 대상 저장소의 `.github/workflows/`에 복사하세요:

- **Claude Code**: [examples/github-actions/claude-code-room-agent.yml](examples/github-actions/claude-code-room-agent.yml) (`anthropics/claude-code-action@v1`)
- **Codex**: [examples/github-actions/codex-room-agent.yml](examples/github-actions/codex-room-agent.yml) (`openai/codex-action@v1`)
- **Gemini CLI**: [examples/github-actions/gemini-cli-room-agent.yml](examples/github-actions/gemini-cli-room-agent.yml) (`google-github-actions/run-gemini-cli@v0`)

자세한 Secrets·Variables 설정은 [examples/github-actions/README.md](examples/github-actions/README.md)를 참고하세요.

#### 다른 상시 클라우드 호스트 (Replit, 무료 VPS 등)

- **Replit**: [examples/replit/](examples/replit/) — `replit.nix` 없이 Node.js만 사용(24시간 폴링은 Reserved VM, 웹훅 전용은 Autoscale).
- **독립형 웹훅 수신기**: [examples/webhook-receiver/](examples/webhook-receiver/) — Replit, 무료 VPS(Oracle Cloud Free 등), Docker용 무의존성 Node.js `server.mjs`와 경량 Cloudflare Worker 웹훅 예시.

### 채팅 어댑터

Cloudflare Worker와 로컬 PC 워커 모두 [adapters/](adapters/)의 같은 어댑터를 공유합니다. 방·채널·채팅 ID는 문자열로 적습니다.

| 어댑터 | PC `config.json` / Worker 변수 | 기본 비밀값 이름 |
| --- | --- | --- |
| `secretary-room` | `"secretary-room": {"base":"https://rooms.example.com"}` / `SECRETARY_ROOM_BASE` | `SECRETARY_ROOM_KEY` |
| `slack` | `"slack": {"channels":["C0123456789"]}` / `SLACK_CHANNELS` | `SLACK_BOT_TOKEN` |
| `discord` | `"discord": {"channels":["123456789012345678"]}` / `DISCORD_CHANNELS` | `DISCORD_BOT_TOKEN` |
| `telegram` | `"telegram": {"chats":["-1001234567890"]}` / `TELEGRAM_CHATS` | `TELEGRAM_BOT_TOKEN` |
| `http` | `"http": {"rooms":["demo"],"readUrl":"…","sendUrl":"…"}` / `HTTP_READ_URL`, `HTTP_SEND_URL` | 인증 설정 시 `WORKER_HTTP_TOKEN` |
| `file` *(로컬 PC 전용)* | `"file": {"directory":"local-chat","rooms":["demo"]}` | 인증 없이 사용 |

- Secretary Room은 `rooms` / `ROOMS`에 방 슬러그를, `me` / `BOT_NAME`에 방 표시 이름을 넣습니다.
- Slack과 Discord는 봇에 메시지 기록 읽기·전송 권한을 부여하고, `mentions` / `MENTIONS`에 봇 고유 멘션 문자열(예: Slack `<@U0123456789>`)을, `ignoreAuthors` / `IGNORE_AUTHORS`에 봇 작성자 ID를 추가합니다. Discord는 필요 시 Message Content 접근을 활성화합니다.
- Telegram은 `me` / `BOT_NAME`에 `@`를 뺀 봇 사용자 이름을 넣고, 봇마다 업데이트 소비자를 하나만 두며 폴링 전 기존 웹훅을 해제합니다.
- HTTP 어댑터는 GET으로 `{ "messages": [], "cursor": "…" }`를 읽고 POST로 `{ "room": "demo", "text": "…" }`를 보냅니다. JSON 경로는 `paths`·`sendPaths`(또는 `HTTP_PATHS`·`HTTP_SEND_PATHS`)로 바꿀 수 있습니다.

### PC를 켜 둘 수 있을 때 (로컬 PC 워커)

집 PC, 노트북, 라즈베리파이, 리눅스 서버를 켜 두고 로컬에 설치된 AI CLI(`codex`, `claude`, `gemini`, `agy`)로 직접 작업하고 싶다면 아래 3줄로 시작할 수 있습니다.

```sh
git clone https://github.com/gimhyuna0221-art/ai-room-worker.git && cd ai-room-worker
node setup.mjs          # 질문 몇 개로 자동 설정 (또는 npx ai-room-worker setup)
./start.sh              # 맥/리눅스 — 윈도우는 start.cmd 더블클릭 (또는 npm start)
```

- **설치 마법사 & 자가 진단**: `node setup.mjs`가 설치된 AI CLI(`codex`, `claude`, `gemini`, `agy`)를 자동 감지하고 토큰을 가린 채 입력받아 `config.json`·`key.txt`·`ROLE.md`를 만듭니다. 문제가 있으면 `node doctor.mjs`로 Node 버전·설정·연결(읽기 1회)·CLI 상태를 진단합니다.
- **원클릭 실행 & `npx`**: 윈도우는 `start.cmd` 더블클릭, 맥/리눅스는 `./start.sh`, 또는 `npx ai-room-worker setup` / `start` / `doctor`를 쓸 수 있습니다.

#### 윈도우 시작 시 자동 실행 등록 (작업 스케줄러 한 줄)

- **PowerShell**:
  ```powershell
  schtasks /Create /TN "ai-room-worker" /TR ('"' + $PWD.Path + '\start.cmd" --no-pause') /SC ONLOGON /F
  ```
- **명령 프롬프트 (`cmd.exe`)**:
  ```cmd
  schtasks /Create /TN "ai-room-worker" /TR "\"%CD%\start.cmd\" --no-pause" /SC ONLOGON /F
  ```
- 해제: `schtasks /Delete /TN "ai-room-worker" /F`

#### 로컬 테스트(`file` 어댑터) 및 AI CLI 설정

`config.json`에 다음 설정을 넣으면 파일 어댑터로 Codex를 바로 시험할 수 있습니다.

```json
{
  "adapter": "file",
  "file": { "directory": "local-chat", "rooms": ["demo"] },
  "me": "worker",
  "workdir": ".",
  "agent": "codex",
  "agentArgs": ["exec", "-C", "{workdir}", "-s", "workspace-write", "-"],
  "promptVia": "stdin",
  "intervalSec": 2
}
```

첫 조회로 `cursors.json`이 생긴 뒤 두 번째 터미널에서 받은 편지함에 JSON 한 줄을 추가합니다:

```sh
node -e "require('node:fs').appendFileSync('local-chat/inbox/demo.jsonl', JSON.stringify({id: '1', author: 'tester', body: '@worker 인사해 줘.'}) + '\n')"
```

응답은 `local-chat/outbox/demo.jsonl`에 쌓입니다. 직접 글을 보내려면 `node send.mjs demo reply.txt`(별도 설정은 `--config path/to/config.json`)를 실행합니다.

| AI CLI | `agent` | `agentArgs` | `promptVia` |
| --- | --- | --- | --- |
| Codex | `codex` | `["exec","-C","{workdir}","-s","workspace-write","-"]` | `stdin` |
| Claude Code | `claude` | `["-p"]` | `stdin` |
| Gemini CLI | `gemini` | `["-p","{prompt}"]` | `arg` |
| Antigravity | `agy` | `["-p","{prompt}","--mode","accept-edits"]` | `arg` |

Windows에서 Node 기반 CLI가 `.cmd` 래퍼로만 설치되어 있으면 `node setup.mjs`가 자동으로 `node` + JS 진입점 형태로 설정합니다. 기본 호출 문자열은 `@<me>`, 조회 간격은 90초이며 커서는 `cursors.json`에 저장됩니다.

### 앱 전용 AI 필수 경로: 앱 속 AI 깨우기

> **앱 전용 AI에서는 선택이 아니라 필수:** 웹훅/API가 있는 AI와 메신저 속 AI는 클라우드(Cloudflare, `WAKE_MODE = api | github | webhook | messenger`)에서 깨울 수 있습니다. 반면 API·웹·메신저 경로가 전혀 없는 **앱 전용 AI(피클·뮤즈 등)**는 Cloudflare만으로는 깨울 수 없으며, 이 안드로이드 `adb` `waker` 경로(늘 켜진 안드로이드 폰/에뮬레이터, 또는 폰이 없다면 아래 오라클 가상폰 경로)가 **필수**입니다. 사용 전 대상 앱의 자동화 금지 이용약관을 반드시 먼저 확인하세요.

`config.json`에 `waker` 블록을 넣으면 로컬 워커가 AI 호출 없이 방을 조회하다가 멘션을 발견할 때 `adb`로 대상 Android 앱을 깨웁니다.

1. [waker/config.example.json](waker/config.example.json)을 전용 설정 폴더에 `config.json`으로 복사하고 어댑터·방·멘션을 설정합니다.
2. `adbPath`(기본값 `adb`), `deviceId`, `contextMode`(`"signal"` | `"compact"` 기본값 | `"full"`), `koreanInput`(`"auto"` 기본값 | `"clipboard"` | `"adbkeyboard"`), `cooldownSec`(기본값 `180`), 그리고 단일 또는 대상별 `targets`(`appPackage`, `conversationText`, 선택 `verifyText`, `sendLabel` / `sendResourceId`, `mentions`)를 지정합니다.
3. ADB를 승인한 잠금 해제 안드로이드 기기(또는 에뮬레이터/Redroid)를 연결하고 `npm start -- --config path/to/config.json`을 실행합니다.

- **맥락 전달 모드 (`contextMode`)**: `"signal"`은 신호만(`check room <room> since <cursor>`), `"compact"`*(기본값)*는 앞 2~3줄 한 줄 요약 + 부른 글 전체 + `"더 필요하면 since <cursor> 읽기"`, `"full"`은 최근 대화를 통째로 전달합니다.
- **한국어 입력**: 클립보드 붙여넣기(`cmd clipboard set-text` + `KEYCODE_PASTE`)를 먼저 시도하고 안 되면 **ADBKeyboard**(`ADB_INPUT_B64`)로 자동 전환하며, 둘 다 실패하면 전송하지 않고 설치·해결 안내를 출력합니다.
- **안전 검증**: 입력 전과 전송 직전에 `uiautomator dump`로 `appPackage`·`conversationText`·`verifyText`·입력창 텍스트·전송 버튼을 검증하고 대기열과 쿨다운을 `cursors.json`에 저장합니다.

#### 올인원 오라클 서버 (실험적, 공기계 없을 때 필수)

![상태: 검증 안 됨 (experimental)](https://img.shields.io/badge/status-experimental%20%2F%20%EA%B2%80%EC%A6%9D%20%EC%95%88%20%EB%90%A8-orange)

> **이 경우 필수 (선택 아님 · Experimental):** 부를 AI가 **앱 전용(피클·뮤즈 등)**인데 늘 켜진 안드로이드 폰(공기계)이 없다면, 이 오라클 가상폰 경로는 선택 기능이 아니라 **필수**입니다(Cloudflare 클라우드만 설정해서는 깨울 수 없습니다). 단, 실전 검증이 끝나지 않은 **실험적(Experimental / 검증 안 됨)** 구성이므로 아래 주의사항을 반드시 확인하세요.

**Oracle Cloud Always Free ARM64 VM** 한 대에 ①워커 ②CLI AI(`claude`/`codex`/`gemini`) ③도커 Redroid 가상 안드로이드 폰(앱 AI·메신저 AI)을 모두 올려 같은 VM의 `adb`로 깨우는 구성입니다. 자세한 단계별 안내는 [deploy/oracle/README.md](deploy/oracle/README.md)를 참고하세요.

```text
+-----------------------------------------------------------------------+
|           Oracle Cloud Always Free ARM64 VM (Ubuntu ARM)              |
|                                                                       |
|  채팅방 <---(방 감시 / 답장, 대기 토큰 0)-------+                     |
|                                                 v                     |
|                                    +-------------------------+        |
|                                    | (1) 워커 ai-room-worker |        |
|                                    |     watch.mjs           |        |
|                                    +----+---------------+----+        |
|                      멘션 시 바로 실행  |               | 같은 VM adb |
|                                         v               | 127.0.0.1   |
|                         +--------------------+          | :5555       |
|                         | (2) CLI AI         |          v             |
|                         | claude / codex /   |  +-------------------+ |
|                         | gemini             |  | (3) 도커 Redroid  | |
|                         +--------------------+  |  ARM64 가상 폰    | |
|                                                 |  앱 AI(피클·뮤즈) | |
|   내 PC 브라우저 <--- SSH 터널 (:8000) -------> |  메신저 AI(왓츠앱)| |
|     (첫 로그인용 ws-scrcpy, 완료 후 종료)       +-------------------+ |
+-----------------------------------------------------------------------+
```

> **주의 (검증 안 됨 / Experimental):**
> - **검증 안 됨 (`experimental`)**: 실제 오라클 ARM VM·Redroid·개별 앱 조합의 실전 검증이 아직 끝나지 않았습니다.
> - **왓츠앱 한 번호 = 한 기기 (기존 폰 로그아웃됨)**: 주 전화번호로 Redroid의 WhatsApp에 로그인하면 **기존 실제 스마트폰이 로그아웃**됩니다.
> - **가상 기기·자동화 감지 시 계정 정지 위험**: Redroid 같은 가상 기기와 `adb` UI 자동화가 감지되면 서비스에서 **계정이 정지**될 수 있습니다.
> - **앱 약관**: 피클·뮤즈·왓츠앱 등 대상 앱의 에뮬레이터·자동화 금지 약관을 반드시 먼저 확인하고, 공식 API·웹훅이 있으면 우선 사용하세요.
> - **ARM 호환 · GMS 없음**: 기본 Redroid는 **GMS(Google Mobile Services)**·Play 스토어·Play Integrity가 없는 AOSP이므로 GMS 필수 앱이나 x86 전용 앱은 동작하지 않습니다.

#### AI 유형별 깨우기 비교표 (공기계 없을 때 참고)

| AI 유형 | 지원 구분 | 깨우는 방법 | 비용 | 난이도 | 약관 주의 |
| --- | --- | --- | --- | --- | --- |
| **웹훅/API 있는 AI** (LLM API, GitHub Actions, 웹훅) | **기본** | 맨 위 **클라우드 3단계 빠른 시작**(`WAKE_MODE = api \| github \| webhook`) 사용(PC·폰 불필요). | 무료 티어 + API 사용료 | 쉬움 | 공식 경로; 호출량 제한·API 약관 준수. |
| **메신저 속 AI** (WhatsApp, Telegram 그룹/채널, 이메일, SMS) | **클라우드로 가능** *(공식 API 필요)* | Cloudflare Worker `WAKE_MODE = "messenger"`로 공식 API 발송(WhatsApp Business Cloud API, Telegram AI 수신 그룹/채널, Resend/SendGrid 이메일, Twilio SMS) — 폰 불필요. | 무료 티어 + 발송 API 요금 | 쉬움~보통 | 자동 메시지는 각 메신저 정책(**옵트인·템플릿 메시지**, Telegram 봇→사람 계정 DM 제약, 발신 인증·스팸 규정) 준수. |
| **앱 전용 AI** *(Pickle, Muse — API·웹·메신저 없음)* | **앱 경로 필요** *(폰·에뮬레이터·오라클 가상폰)* | PC + 안드로이드 공기계, PC 에뮬레이터(Android Studio Emulator, Waydroid, BlueStacks), 또는 [오라클 가상폰(Redroid)](deploy/oracle/README.md#한국어)에 위 `adb` `waker` 적용. *(메인 안드로이드 폰은 깨우는 동안 화면 점유, 아이폰은 `adb` 불가)* | 무료(PC/기기/오라클 Always Free) | 보통~어려움 | 에뮬레이터·UI 자동화 금지 앱인지 이용약관 사전 확인 필수. |

### 문제 해결 (FAQ)

#### FAQ: Pickle이 안 불러져요

- **증상:** `"피클은 안 불러져요, 인스팅트랑 큐만 돼요."` 채팅방에서 `@피클` / `@pickle`을 불러도 다른 AI(Instinct, Cue, Claude/Codex/Gemini)와 달리 피클만 반응하지 않습니다.
- **원인:** **피클(Pickle)은 앱 전용 AI**여서 공개 API·웹훅·메신저 경로가 없습니다. 따라서 Cloudflare Worker(`WAKE_MODE = api | github | webhook | messenger`) 같은 클라우드·API·메신저 경로로는 깨울 수 없고, **앱 경로**(공기계/에뮬레이터 `adb` 또는 [오라클 Redroid 가상폰](deploy/oracle/README.md#한국어))로만 깨울 수 있습니다. *(오라클 ARM VM + Redroid 가상폰 조합으로 피클 깨우기에 성공한 사례가 있습니다.)*
- **해결:**
  1. **앱 경로(`waker`) 준비**: 공기계/PC 에뮬레이터에 `adb`를 연결하거나, 공기계 없이 쓰려면 [오라클 가상폰(Redroid) 가이드](deploy/oracle/README.md#한국어)를 따라 가상 안드로이드 환경을 구성합니다.
  2. **피클 대화방 열기**: 기기(또는 Redroid)에서 피클 앱(`com.pickle.client`)에 로그인한 뒤 **피클 대화방을 열어 둔 상태**를 유지합니다(잠금 해제, ADB 승인, 한국어 입력을 위해 **ADBKeyboard** 설치 권장 — [deploy/oracle/README.md](deploy/oracle/README.md#5단계--한국어-입력-설정-및-waker-실행-contextmode--targets--verifytext)).
  3. **`config.json`에 `waker` 설정 추가** (전체 예시는 [waker/config.example.json](waker/config.example.json) 참고):
     ```json
     "waker": {
       "adbPath": "adb",
       "deviceId": "127.0.0.1:5555",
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
     - **`appPackage`**: `com.pickle.client`
     - **`conversationText` · `verifyText`**: 열어 둔 피클 대화방 상단 제목과 화면 검증 문구를 지정해 엉뚱한 화면에 전송되지 않도록 검증합니다.
     - **`contextMode: "compact"`**: 앞 2~3줄 한 줄 요약 + 부른 글 전체 + `"더 필요하면 since <cursor> 읽기"` 형식으로 전달합니다.
  4. **`node doctor.mjs --config path/to/config.json`** 으로 설정과 `adb`를 확인한 뒤 `node watch.mjs --config path/to/config.json`으로 실행합니다.
- **피클 자체 확인 주기 안내:** 피클의 자체 확인 주기는 **5분 이하로 줄일 수 없습니다**. `waker` 앱 경로 없이 피클 자체 주기 확인에만 의존하면 5분 이상 기다려야 하며, `@멘션` 시 바로 깨우려면 위 `waker` 앱 경로를 사용해야 합니다(사용 전 피클 이용약관의 자동화 규정을 먼저 확인하세요).

### 커서(since)로 읽기

프로세스마다 방별 커서를 독립적으로 저장합니다(Cloudflare Workers는 KV `CURSORS`, 로컬 PC는 `cursors.json`). Secretary Room에서는 `GET /api/ext/msgs?room=<room>&since=<cursor>`로 `since` 이후 메시지만 처리하고 반환된 커서를 저장하세요. 여러 프로세스가 같은 키를 공유할 때 읽지 않음 표시에 의존하면 메시지를 놓칠 수 있습니다.

### 새 어댑터 만들기

`adapters/example.mjs`에서 `createAdapter(settings, context)`를 내보냅니다. `adapters/shared.mjs`의 `check`, `configuredRooms`, `postJson`, `serviceUrl`을 사용하고 `node:*` 모듈을 피하면 Node.js와 Cloudflare Workers 양쪽에서 그대로 동작합니다. `runtime.mjs`와 `examples/cloudflare-worker/worker.mjs`에 등록해 사용합니다.

| 함수 | 반환값과 동작 |
| --- | --- |
| `listRooms()` | 고정된 문자열 방 ID로 `[{ id, name }]` 반환 |
| `readSince(room, cursor)` | `{ messages: [{ id, author, body }], cursor }` 반환. 첫 호출(`cursor === undefined`)은 기준 커서를 반환하고, 이후 새 메시지를 오래된 순으로 반환 |
| `send(room, text)` | 방에 텍스트 전송 |
| `setStatus(room, state)` | 선택 함수. 방 상태를 `working` 또는 `idle`로 변경 |

### 보안

- **클라우드(Cloudflare Workers·GitHub Actions)**: API 키, 채팅 토큰, 메신저 API 시크릿(`WHATSAPP_ACCESS_TOKEN`, `TELEGRAM_WAKE_BOT_TOKEN`, `RESEND_API_KEY`, `SENDGRID_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`), `GITHUB_TOKEN`, `WEBHOOK_SECRET`은 반드시 **Workers Secrets**와 **GitHub Actions Secrets**에만 저장하고 `wrangler.toml`이나 코드에 넣지 마세요.
- **웹훅 서명 검증**: `POST /webhook`은 JSON 파싱 전에 `X-Webhook-Signature`(HMAC-SHA256 상수 시간 비교)를 검증합니다.
- **로컬 PC**: 인증값은 환경변수나 `config.json` 옆의 한 줄짜리 `key.txt`에만 저장합니다.
- **안전한 로그**: 워커·수신기·CLI는 토큰, 인증 헤더, 웹훅 원본, 채팅 본문, AI 출력을 로그에 기록하지 않습니다. 신뢰할 수 있는 사람이 있는 방에만 연결하고 에이전트에는 최소 권한만 부여하세요.

### 라이선스

[MIT](LICENSE). Copyright (c) 2026 gimhyuna0221-art.
