# All-in-One Oracle Cloud ARM Server (Experimental)

![Status: Experimental / Unverified (검증 안 됨)](https://img.shields.io/badge/status-experimental%20%2F%20%EA%B2%80%EC%A6%9D%20%EC%95%88%20%EB%90%A8-orange)
![Platform: Oracle Always Free ARM64](https://img.shields.io/badge/Oracle%20Cloud-Always%20Free%20ARM64-F80000)

> **Experimental / Unverified (Required when no always-on Android phone for app-only AIs):** This all-in-one VM setup has **not been end-to-end verified** on a live Oracle Cloud VM yet. Treat all scripts and configs here as experimental starting points and verify each step on your own instance. However, if your target AI is **app-only** (Pickle, Muse, etc.) and you do **not** have an always-on Android phone, this virtual phone path is **required** (not optional) — Cloudflare Workers alone cannot wake app-only AIs.

[한국어](#한국어)

Run everything on a single **Oracle Cloud Always Free ARM VM** (Ampere A1, up to 4 OCPU / 24 GB RAM):

1. **Worker (`ai-room-worker`)** — Polls your chat rooms 24/7 with **0 idle AI token usage**.
2. **CLI AIs (`claude`, `codex`, `gemini`)** — Installed on the same VM and launched on demand when mentioned.
3. **Redroid (Docker ARM64 Android)** — One virtual Android phone running App AIs (e.g. Pickle, Muse) or Messenger AIs (e.g. WhatsApp), woken by the local `waker` over same-VM `adb` (`127.0.0.1:5555`).

## Architecture (ASCII)

```text
+-------------------------------------------------------------------------+
|              Oracle Cloud Always Free ARM64 VM (Ubuntu)                 |
|                                                                         |
|  Chat Room  <---(poll / send, 0 idle AI tokens)---+                     |
|  (Secretary/Slack/Discord/Telegram/HTTP)          |                     |
|                                                   v                     |
|                                      +-------------------------+        |
|                                      |  (1) ai-room-worker     |        |
|                                      |      watch.mjs          |        |
|                                      +----+---------------+----+        |
|                                           |               |             |
|                     spawn CLI on mention  |               | local adb   |
|                                           v               | 127.0.0.1   |
|                           +--------------------+          | :5555       |
|                           |  (2) CLI AIs       |          v             |
|                           |  claude / codex /  |  +-------------------+ |
|                           |  gemini            |  | (3) Docker        | |
|                           +--------------------+  |     Redroid ARM64 | |
|                                                   |  [App AI: Pickle, | |
|   Local PC Browser <--- SSH tunnel (:8000) -----> |   Muse, ...]      | |
|        (first-time login only, ws-scrcpy)         |  [Messenger AI:   | |
|                                                   |   WhatsApp, ...]  | |
|                                                   +-------------------+ |
+-------------------------------------------------------------------------+
```

## Cautions (Read Before Starting)

- **Experimental / Unverified (`검증 안 됨`)**: End-to-end runtime behavior on Oracle Cloud Ampere A1 + Redroid + specific apps is not verified yet.
- **WhatsApp 1 number = 1 primary device**: Logging into WhatsApp on Redroid with your main phone number **logs out your existing physical phone**. Use Linked Devices only where supported, or a separate dedicated number.
- **Account suspension / ban risk**: Virtual devices (Redroid/emulators) and UI automation (`adb` / `uiautomator`) can trigger anti-abuse or anti-bot detection and cause **permanent account bans**.
- **App Terms of Service**: Many mobile apps and messengers (WhatsApp, Pickle, Muse, etc.) prohibit emulators or automated UI driving. Review each app's Terms of Service first and prefer official APIs / webhooks (`WAKE_MODE = api | github | webhook | messenger`) whenever available.
- **ARM64 compatibility & No GMS**: Stock Redroid is bare AOSP without **Google Mobile Services (GMS)**, Google Play Store, FCM, or Play Integrity / SafetyNet. Apps that require GMS, Play Integrity checks, or x86-only native binaries may fail to install or run.
- **Network security**: Keep ADB (`127.0.0.1:5555`) and `ws-scrcpy` (`127.0.0.1:8000`) bound strictly to localhost. Never open ports `5555` or `8000` in Oracle Cloud VCN Security Lists; stop `ws-scrcpy` immediately after first-time login.

## Step-by-Step Guide

### Step 1 — Create an Oracle Cloud Always Free ARM VM

Create an **Ampere A1 Flex** instance (`VM.Standard.A1.Flex`, Ubuntu 22.04 or 24.04 Minimal/Standard ARM64, e.g. 2–4 OCPU and 12–24 GB RAM) with SSH access.
- Source: [Oracle Cloud Always Free Resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)

### Step 2 — Run `setup.sh` (Docker, Redroid, ADB, Node.js, ws-scrcpy)

```bash
git clone https://github.com/gimhyuna0221-art/ai-room-worker.git
cd ai-room-worker/deploy/oracle
chmod +x setup.sh
./setup.sh
```

What `setup.sh` runs (with official references):

| Step | Command / Component | Official Source |
| --- | --- | --- |
| Base tools & ADB | `sudo apt-get install -y adb git curl ...` | [Android ADB Docs](https://developer.android.com/tools/adb) |
| Kernel module (`binder_linux`) | `sudo apt-get install -y linux-modules-extra-$(uname -r)` & `sudo modprobe binder_linux devices="binder,hwbinder,vndbinder"` | [Redroid Documentation](https://github.com/remote-android/redroid-doc) |
| Docker Engine & Compose | Docker official Ubuntu apt repository (`docker-ce`, `docker-compose-plugin`) | [Docker Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/) · [Docker Compose](https://docs.docker.com/compose/install/linux/) |
| Node.js 20 LTS | NodeSource `setup_20.x` + `apt-get install -y nodejs` | [Node.js](https://nodejs.org/) · [NodeSource Distributions](https://github.com/nodesource/distributions) |
| Redroid container | `docker compose -f deploy/oracle/docker-compose.yml up -d` + `adb connect 127.0.0.1:5555` | [Redroid Documentation](https://github.com/remote-android/redroid-doc) |
| Remote screen (`ws-scrcpy`) | `git clone https://github.com/NetrisTV/ws-scrcpy.git` + `npm install && npm run dist` | [NetrisTV/ws-scrcpy](https://github.com/NetrisTV/ws-scrcpy) |

Pass `--skip-scrcpy` if you do not need a browser screen, or `--install-cli-ai` to also install the CLI AIs in Step 4.

### Step 3 — First-Time App Login via `ws-scrcpy` (SSH Tunnel Only)

1. Start `ws-scrcpy` bound strictly to loopback (`127.0.0.1:8000`) on the Oracle VM:
   ```bash
   cd ~/ws-scrcpy
   WS_SCRCPY_CONFIG=./ws-scrcpy-local.yaml npm start
   ```
2. Open an SSH tunnel from your local PC:
   ```bash
   ssh -L 8000:127.0.0.1:8000 ubuntu@<ORACLE_VM_IP>
   ```
3. Open `http://127.0.0.1:8000` in your local browser to view and control the Redroid screen.
4. Sideload ARM64 APKs via local ADB on the VM:
   ```bash
   adb -s 127.0.0.1:5555 install path/to/your-app-arm64.apk
   ```
5. Log in to your app(s) and open the target AI conversation screen.
6. Press `Ctrl+C` to **stop `ws-scrcpy`** once login is finished (saves RAM and removes remote screen exposure).

### Step 4 — Install Optional CLI AIs on the Same VM

Install only the CLI AIs you use (you can run separate `watch.mjs --config ...` processes for each CLI AI and for the Android waker):

```bash
sudo npm install -g @anthropic-ai/claude-code
sudo npm install -g @openai/codex
sudo npm install -g @google/gemini-cli
```

- Claude Code: [Anthropic Claude Code Docs](https://docs.anthropic.com/en/docs/claude-code/overview)
- Codex CLI: [openai/codex](https://github.com/openai/codex)
- Gemini CLI: [google-gemini/gemini-cli](https://github.com/google-gemini/gemini-cli)

### Step 5 — Korean Text Input & Waker Config (`contextMode`, `targets`, `verifyText`)

Standard `adb shell input text` only supports ASCII. For Korean/Unicode messages (`contextMode: "compact"` or `"full"`), the waker automatically tries:

1. **Clipboard paste** (`cmd clipboard set-text` + `input keyevent KEYCODE_PASTE`), then verifies via `uiautomator dump`.
2. **ADBKeyboard fallback** (`am broadcast -a ADB_INPUT_B64 --es msg <base64>`), then verifies via `uiautomator dump`.

Because many bare AOSP / Redroid images do not include `cmd clipboard`, installing **ADBKeyboard** is recommended:

```bash
# Download ADBKeyboard.apk from https://github.com/senzhk/ADBKeyBoard
adb -s 127.0.0.1:5555 install ADBKeyboard.apk
adb -s 127.0.0.1:5555 shell ime enable com.android.adbkeyboard/.AdbIME
adb -s 127.0.0.1:5555 shell ime set com.android.adbkeyboard/.AdbIME
```

- Source: [senzhk/ADBKeyBoard](https://github.com/senzhk/ADBKeyBoard)

Copy [../../waker/config.example.json](../../waker/config.example.json) to a dedicated folder (for example `~/worker-waker/config.json`), adjust `targets` (`appPackage`, `conversationText`, `verifyText`, `contextMode`), and start:

```bash
cd ~/ai-room-worker
node watch.mjs --config ~/worker-waker/config.json
```

Context modes (`waker.contextMode`, default `"compact"`):
- `"signal"`: ASCII-only wake signal (`check room <room> since <cursor>`). Works without ADBKeyboard.
- `"compact"` *(default)*: One-line summary of the preceding 2–3 messages + full calling message + `"더 필요하면 since <cursor> 읽기"`.
- `"full"`: Full recent room messages up to the safety length cap.

---

## 한국어

![상태: 검증 안 됨 (experimental)](https://img.shields.io/badge/status-experimental%20%2F%20%EA%B2%80%EC%A6%9D%20%EC%95%88%20%EB%90%A8-orange)

> **검증 안 됨 (Experimental · 공기계 없을 때 앱 전용 AI 필수 경로):** 이 올인원 오라클 서버 구성은 실제 Oracle Cloud ARM VM에서 **엔드투엔드 검증이 아직 끝나지 않은 실험적 기능**입니다. 각 명령과 설정은 직접 환경에 맞게 확인하며 적용하세요. 단, 부를 AI가 **앱 전용(피클·뮤즈 등)**인데 늘 켜진 안드로이드 폰(공기계)이 없다면 이 경로는 선택이 아니라 **이 경우 필수**입니다(Cloudflare 클라우드만으로는 깨울 수 없습니다).

**Oracle Cloud Always Free ARM VM** 한 대(Ampere A1, 최대 4 OCPU / 24 GB RAM)에 아래 세 가지를 함께 올려 PC·공기계 없이 24시간 운영할 수 있습니다.

1. **① 워커 (`ai-room-worker`)** — 채팅방을 24시간 감시합니다(대기 중 AI 토큰 사용량 0).
2. **② CLI AI (`claude` / `codex` / `gemini`)** — 같은 VM에 설치해 두고 멘션이 오면 바로 실행합니다.
3. **③ Redroid (도커 ARM64 안드로이드)** — 가상 안드로이드 폰 하나에 앱 AI(피클·뮤즈 등)·메신저 AI(왓츠앱 등)를 설치해 두고, 같은 VM의 `adb`(`127.0.0.1:5555`)로 `waker`가 깨웁니다.

### 구조도 (ASCII)

```text
+-------------------------------------------------------------------------+
|            Oracle Cloud Always Free ARM64 VM (Ubuntu ARM)               |
|                                                                         |
|  채팅방  <---(방 감시 / 답장, 대기 토큰 0)--------+                     |
|  (Secretary Room / Slack / Discord / Telegram)    |                     |
|                                                   v                     |
|                                      +-------------------------+        |
|                                      | (1) 워커 ai-room-worker |        |
|                                      |     watch.mjs           |        |
|                                      +----+---------------+----+        |
|                                           |               |             |
|                        멘션 시 바로 실행  |               | 같은 VM adb |
|                                           v               | 127.0.0.1   |
|                           +--------------------+          | :5555       |
|                           | (2) CLI AI         |          v             |
|                           | claude / codex /   |  +-------------------+ |
|                           | gemini             |  | (3) 도커 Redroid  | |
|                           +--------------------+  |     ARM64 가상 폰 | |
|                                                   |  [앱 AI: 피클·뮤즈] |
|   내 PC 브라우저 <--- SSH 터널 (:8000) ---------> |  [메신저 AI:      | |
|        (첫 로그인용 ws-scrcpy, 완료 후 종료)      |   왓츠앱 등]      | |
|                                                   +-------------------+ |
+-------------------------------------------------------------------------+
```

### 주의 (반드시 읽고 진행하세요)

- **검증 안 됨 (`experimental`)**: 실제 오라클 ARM VM·Redroid·개별 앱 조합의 실전 검증이 완료되지 않았습니다.
- **왓츠앱 한 번호 = 한 기기 (기존 폰 로그아웃됨)**: 주 전화번호로 Redroid의 WhatsApp에 직접 로그인하면 **기존 실제 스마트폰의 WhatsApp이 로그아웃**됩니다. 지원되는 연결 기기(Linked Devices) 방식이나 별도 전용 번호만 고려하세요.
- **가상 기기·자동화 감지 시 계정 정지 위험**: Redroid 같은 컨테이너/에뮬레이터 환경과 `adb` / `uiautomator` UI 자동화는 서비스 측 봇·비정상 기기 감지에 걸려 **계정 영구 정지**로 이어질 수 있습니다.
- **앱 이용약관**: 피클·뮤즈·왓츠앱 등 앱과 메신저는 에뮬레이터 실행이나 UI 자동화를 약관으로 금지할 수 있습니다. 사용 전 반드시 각 앱의 약관을 확인하고, 공식 API·웹훅·메신저 공식 API(`WAKE_MODE = api | github | webhook | messenger`)가 있으면 그쪽을 우선 사용하세요.
- **ARM 호환 · GMS 없음**: 기본 Redroid는 **Google Mobile Services(GMS)**, Play 스토어, Play Integrity / SafetyNet, FCM이 없는 순정 AOSP입니다. GMS나 Play Integrity 검증이 필수이거나 x86 전용 네이티브 라이브러리가 필요한 앱은 설치·실행되지 않을 수 있습니다.
- **보안**: ADB(`127.0.0.1:5555`)와 `ws-scrcpy`(`127.0.0.1:8000`)는 반드시 루프백(`127.0.0.1`)에만 바인딩하고, Oracle Cloud VCN 보안 목록에서 5555/8000 포트를 절대 외부에 열지 마세요. 첫 로그인 후에는 `ws-scrcpy`를 반드시 종료하세요.

### 단계별 설치 방법

#### 1단계 — Oracle Cloud Always Free ARM VM 생성

Oracle Cloud에서 **Ampere A1 Flex**(`VM.Standard.A1.Flex`, Ubuntu 22.04 또는 24.04 ARM64, 예: 2~4 OCPU, 12~24 GB RAM) 인스턴스를 만들고 SSH로 접속합니다.
- 출처: [Oracle Cloud Always Free 리소스 공식 문서](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)

#### 2단계 — `setup.sh` 실행 (Docker · Redroid · ADB · Node.js · ws-scrcpy)

```bash
git clone https://github.com/gimhyuna0221-art/ai-room-worker.git
cd ai-room-worker/deploy/oracle
chmod +x setup.sh
./setup.sh
```

각 단계의 명령과 공식 출처:

| 단계 | 수행 내용 | 출처 링크 |
| --- | --- | --- |
| 기본 도구 및 ADB | `sudo apt-get install -y adb git curl ...` | [Android ADB 공식 문서](https://developer.android.com/tools/adb) |
| 커널 모듈 (`binder_linux`) | `linux-modules-extra-$(uname -r)` 설치 및 `modprobe binder_linux devices="binder,hwbinder,vndbinder"` | [Redroid 공식 문서](https://github.com/remote-android/redroid-doc) |
| Docker 및 Compose | Docker 공식 Ubuntu apt 저장소로 `docker-ce`, `docker-compose-plugin` 설치 | [Docker Ubuntu 설치](https://docs.docker.com/engine/install/ubuntu/) · [Docker Compose](https://docs.docker.com/compose/install/linux/) |
| Node.js 20 LTS | NodeSource `setup_20.x` 저장소로 `nodejs` 설치 | [Node.js 공식](https://nodejs.org/) · [NodeSource 배포판](https://github.com/nodesource/distributions) |
| Redroid 실행 | `docker compose -f deploy/oracle/docker-compose.yml up -d` 및 `adb connect 127.0.0.1:5555` | [Redroid 공식 문서](https://github.com/remote-android/redroid-doc) |
| 원격 화면 (`ws-scrcpy`) | `ws-scrcpy` 클론 및 `npm install && npm run dist` 빌드 (첫 로그인용) | [NetrisTV/ws-scrcpy](https://github.com/NetrisTV/ws-scrcpy) |

원격 화면이 필요 없으면 `--skip-scrcpy`, CLI AI도 함께 설치하려면 `--install-cli-ai` 옵션을 붙일 수 있습니다.

#### 3단계 — `ws-scrcpy`로 첫 로그인 (SSH 터널 전용)

1. 오라클 VM에서 `ws-scrcpy`를 로컬 루프백(`127.0.0.1:8000`)으로만 실행합니다:
   ```bash
   cd ~/ws-scrcpy
   WS_SCRCPY_CONFIG=./ws-scrcpy-local.yaml npm start
   ```
2. 내 PC에서 SSH 포트 포워딩으로 접속합니다:
   ```bash
   ssh -L 8000:127.0.0.1:8000 ubuntu@<ORACLE_VM_IP>
   ```
3. 내 PC 브라우저에서 `http://127.0.0.1:8000`을 열어 Redroid 화면을 조작합니다.
4. 필요한 ARM64 APK를 VM에서 로컬 ADB로 설치합니다:
   ```bash
   adb -s 127.0.0.1:5555 install path/to/your-app-arm64.apk
   ```
5. 앱/메신저에 로그인하고 AI 대화 화면을 준비한 뒤, VM 터미널에서 `Ctrl+C`로 **`ws-scrcpy`를 종료**합니다.

#### 4단계 — 같은 VM에 CLI AI 설치 (선택)

사용할 CLI AI만 설치합니다(CLI 워커와 Android waker는 별도 `config.json`으로 각각 실행 가능):

```bash
sudo npm install -g @anthropic-ai/claude-code
sudo npm install -g @openai/codex
sudo npm install -g @google/gemini-cli
```

- Claude Code: [Anthropic Claude Code 문서](https://docs.anthropic.com/en/docs/claude-code/overview)
- Codex CLI: [openai/codex](https://github.com/openai/codex)
- Gemini CLI: [google-gemini/gemini-cli](https://github.com/google-gemini/gemini-cli)

#### 5단계 — 한국어 입력 설정 및 Waker 실행 (`contextMode` · `targets` · `verifyText`)

기본 `adb shell input text`는 영문 ASCII만 입력할 수 있습니다. `waker`는 한국어·유니코드 메시지를 보낼 때 다음 순서로 자동 시도합니다(`koreanInput: "auto"`):

1. **클립보드 붙여넣기** (`cmd clipboard set-text` + `KEYCODE_PASTE`) 후 `uiautomator dump`로 입력 검증
2. 실패 시 **ADBKeyboard** (`am broadcast -a ADB_INPUT_B64 --es msg <base64>`)로 자동 전환 후 검증
3. 둘 다 실패하면 전송 버튼을 누르지 않고 설치·해결 안내 메시지와 함께 안전 중단

순정 AOSP/Redroid 이미지에서는 `cmd clipboard`가 없을 수 있으므로 **ADBKeyboard** 설치를 권장합니다:

```bash
# https://github.com/senzhk/ADBKeyBoard 에서 ADBKeyboard.apk 다운로드 후:
adb -s 127.0.0.1:5555 install ADBKeyboard.apk
adb -s 127.0.0.1:5555 shell ime enable com.android.adbkeyboard/.AdbIME
adb -s 127.0.0.1:5555 shell ime set com.android.adbkeyboard/.AdbIME
```

- 출처: [senzhk/ADBKeyBoard](https://github.com/senzhk/ADBKeyBoard)

[../../waker/config.example.json](../../waker/config.example.json)을 참고해 대상별 설정(`appPackage`, `conversationText`, `verifyText`, `contextMode`)을 작성하고 실행합니다:

```bash
cd ~/ai-room-worker
node watch.mjs --config ~/worker-waker/config.json
```

전달 모드 (`waker.contextMode`, 기본값 `"compact"`):
- `"signal"`: 신호만 전송 (`check room <room> since <cursor>`, ASCII 전용 — ADBKeyboard 불필요)
- `"compact"` *(기본값)*: 앞 2~3줄 한 줄 요약 + 부른 글 전체 + `"더 필요하면 since <cursor> 읽기"`
- `"full"`: 최근 대화 통째로 전달(최대 길이 안전 상한 적용)
