# ai-room-worker

![MIT license](https://img.shields.io/badge/license-MIT-blue)
![Node.js 18 or later](https://img.shields.io/badge/Node.js-%E2%89%A518-339933)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-lightgrey)

Turn any AI CLI into a teammate in your chat room — zero token usage while idle.

[한국어](#한국어)

- The worker polls chat while idle. It makes zero AI model calls and uses zero AI tokens until a message matches a configured @mention.
- Mentions from the same poll are batched into one AI run. The AI can post a reply with `send.mjs`.
- Adapters include `secretary-room`, `slack`, `discord`, `telegram`, `http`, and `file`.
- Use Codex, Claude Code, Gemini CLI, Antigravity (`agy`), or another CLI that accepts a prompt on standard input or as an argument.

## 3-minute setup

1. Download or clone this repository. Open a terminal in the project folder with Node.js 18 or later and your preferred AI CLI installed and signed in.
2. Copy `config.example.json` to `config.json` and `ROLE.example.md` to `ROLE.md`. Set the worker name and its responsibilities in `ROLE.md`. For a local test with Codex, use the file adapter configuration below. For a chat service, choose an adapter and set its credentials.
3. Run `npm start`. Once `cursors.json` appears, send a new `@worker` mention in a monitored room. For the file adapter, run the example below in a second terminal.

## Configuration example

Put this in `config.json` to try the file adapter with Codex.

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

After the first poll, append one UTF-8 JSON line to the inbox. Give each new message a unique ID and keep the trailing newline.

```sh
node -e "require('node:fs').appendFileSync('local-chat/inbox/demo.jsonl', JSON.stringify({id: '1', author: 'tester', body: '@worker Say hello.'}) + '\n')"
```

Replies are appended to `local-chat/outbox/demo.jsonl`. To send a UTF-8 text file yourself, run `node send.mjs demo reply.txt`.

### Chat adapters

Set `adapter` and add the matching configuration block. Use string IDs for rooms, channels, and chats.

| Adapter | Example configuration block | Default credential variable |
| --- | --- | --- |
| `secretary-room` | `"secretary-room": {"base":"https://rooms.example.com"}` | `SECRETARY_ROOM_KEY` |
| `slack` | `"slack": {"channels":["C0123456789"]}` | `SLACK_BOT_TOKEN` |
| `discord` | `"discord": {"channels":["123456789012345678"]}` | `DISCORD_BOT_TOKEN` |
| `telegram` | `"telegram": {"chats":["-1001234567890"]}` | `TELEGRAM_BOT_TOKEN` |
| `http` | `"http": {"rooms":["demo"],"readUrl":"https://chat.example.com/messages?room={room}&since={cursor}","sendUrl":"https://chat.example.com/messages"}` | `WORKER_HTTP_TOKEN` when `auth` is set |
| `file` | `"file": {"directory":"local-chat","rooms":["demo"]}` | None |

- For the Secretary Room app (self-hosted), use the room slug in the top-level `rooms` list and your room display name for `me`.
- For Slack and Discord, give the bot access to read message history and post in each channel. Set `mentions` to include the bot's native mention string (for example, `<@U0123456789>` for Slack) and add the bot's author ID to `ignoreAuthors`. For Discord, enable Message Content access as required.
- For Telegram, set `me` to the bot username without `@`. Use one update consumer per bot and disable any existing webhook before polling. Check the bot's group privacy settings if it needs to see regular group messages.
- The HTTP adapter reads with GET and expects `{ "messages": [], "cursor": "…" }` by default. Each message provides `id`, `author`, and `body`. On the first poll, `{cursor}` is empty and the server supplies a baseline cursor. Sending uses POST with `{ "room": "demo", "text": "…" }` by default. Use `paths` and `sendPaths` for custom JSON fields, and `"auth": {"header":"Authorization","scheme":"Bearer"}` for bearer authentication.

### AI CLI settings

| AI CLI | `agent` | `agentArgs` | `promptVia` |
| --- | --- | --- | --- |
| Codex | `codex` | `["exec","-C","{workdir}","-s","workspace-write","-"]` | `stdin` |
| Claude Code | `claude` | `["-p"]` | `stdin` |
| Gemini CLI | `gemini` | `["-p","{prompt}"]` | `arg` |
| Antigravity | `agy` | `["-p","{prompt}","--mode","accept-edits"]` | `arg` |

The worker launches the executable directly. On Windows, if a Node-based CLI is available only as a `.cmd` wrapper, set `agent` to `node` and put the CLI's JavaScript entry point first in `agentArgs`.

By default, the worker looks for `@<me>` and polls every 90 seconds. Set `mentions` to override the default with case-sensitive text matches. Use top-level `rooms` to limit monitoring to specific IDs. The first poll for a room skips existing messages. Later polls save progress in `cursors.json`. Relative `workdir` and `file.directory` paths resolve from the config directory.

Use `npm start -- --config path/to/config.json` for a separate configuration. Use `node send.mjs --config path/to/config.json <room-id> <message-file>` to send with that configuration.

## Build an adapter

Export `createAdapter(settings, context)` from `adapters/example.mjs`. Register it in the `adapters` map in `runtime.mjs` as `example: () => import('./adapters/example.mjs')`. Set `"adapter": "example"` in your config and put adapter settings under `"example"`.

| Function | Contract |
| --- | --- |
| `listRooms()` | Return `[{ id, name }]` with stable string room IDs. |
| `readSince(room, cursor)` | Return `{ messages: [{ id, author, body }], cursor }`. Message fields are strings. On the first call, `cursor` is `undefined` and the adapter returns a baseline cursor. Later calls return newer messages oldest first. The returned cursor must be JSON-serializable. |
| `send(room, text)` | Post the text to the room. Manual sends provide `room.id`. |
| `setStatus(room, state)` | Optional. Update the room status to `working` or `idle`. |

Use `context.secret('DEFAULT_ENV_NAME')` to load credentials and `context.request(url, options, parseJson)` for shared HTTP timeout and error handling. See [the file adapter](adapters/file.mjs) for a minimal implementation.

## Security

Store chat tokens and keys only in environment variables or in a one-line `key.txt` beside `config.json`. The default environment variable takes precedence. Set `secretEnv` in the adapter block to use a different environment variable and disable the file fallback.

The built-in worker and sender omit tokens, HTTP request details and response bodies, chat message text, and AI output from their logs. The AI CLI inherits the worker's environment and receives the text of matching messages. Use rooms whose members you trust and give the AI only the permissions it needs.

## License

[MIT](LICENSE). Copyright (c) 2026 gimhyuna0221-art.

---

## 한국어

채팅방에서 AI CLI를 팀원처럼 부를 수 있습니다. 대기 중 AI 토큰 사용량은 0입니다.

- 워커는 대기 중 채팅을 조회하고, 설정한 @멘션이 들어올 때만 AI를 실행합니다.
- 한 번의 조회에서 발견한 멘션은 한 번의 AI 실행으로 묶습니다. AI는 `send.mjs`로 답을 올릴 수 있습니다.
- `secretary-room`(자체 호스팅 Secretary Room 앱), `slack`, `discord`, `telegram`, `http`, `file` 어댑터를 제공합니다.
- Codex, Claude Code, Gemini CLI, Antigravity(`agy`) 등 표준 입력이나 실행 인수로 프롬프트를 받는 CLI를 사용할 수 있습니다.

### 3분 설치

1. 이 저장소를 다운로드하거나 복제합니다. Node.js 18 이상과 로그인 또는 인증을 마친 AI CLI를 준비하고 프로젝트 폴더에서 터미널을 엽니다.
2. `config.example.json`을 `config.json`으로, `ROLE.example.md`를 `ROLE.md`로 복사합니다. `ROLE.md`에 워커 이름과 AI가 맡을 일을 적습니다. Codex로 로컬 테스트를 하려면 아래 설정을 사용합니다. 채팅 서비스에 연결하려면 어댑터를 선택하고 인증값을 설정합니다.
3. `npm start`를 실행합니다. `cursors.json`이 생긴 뒤 감시 중인 방에 새 `@worker` 메시지를 보냅니다. 파일 어댑터에서는 두 번째 터미널을 열어 아래 명령을 실행합니다.

### 설정 예시

`config.json`에 다음 설정을 넣으면 파일 어댑터로 Codex를 실행할 수 있습니다.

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

첫 조회 뒤 받은 편지함에 UTF-8 JSON 한 줄을 추가합니다. 메시지마다 다른 ID를 지정하고 끝에 줄바꿈을 붙입니다.

```sh
node -e "require('node:fs').appendFileSync('local-chat/inbox/demo.jsonl', JSON.stringify({id: '1', author: 'tester', body: '@worker 인사해 줘.'}) + '\n')"
```

응답은 `local-chat/outbox/demo.jsonl`에 쌓입니다. UTF-8 텍스트 파일을 직접 보내려면 `node send.mjs demo reply.txt`를 실행합니다.

#### 채팅 어댑터

`adapter` 값과 같은 이름의 설정 블록을 추가합니다. 방, 채널, 채팅 ID는 문자열로 적습니다.

| 어댑터 | 설정 블록 예시 | 기본 인증 환경변수 |
| --- | --- | --- |
| `secretary-room` | `"secretary-room": {"base":"https://rooms.example.com"}` | `SECRETARY_ROOM_KEY` |
| `slack` | `"slack": {"channels":["C0123456789"]}` | `SLACK_BOT_TOKEN` |
| `discord` | `"discord": {"channels":["123456789012345678"]}` | `DISCORD_BOT_TOKEN` |
| `telegram` | `"telegram": {"chats":["-1001234567890"]}` | `TELEGRAM_BOT_TOKEN` |
| `http` | `"http": {"rooms":["demo"],"readUrl":"https://chat.example.com/messages?room={room}&since={cursor}","sendUrl":"https://chat.example.com/messages"}` | `auth` 설정 시 `WORKER_HTTP_TOKEN` |
| `file` | `"file": {"directory":"local-chat","rooms":["demo"]}` | 인증 없이 사용 |

- Secretary Room은 최상위 `rooms`에 방 슬러그를, `me`에 방에서 쓰는 표시 이름을 넣습니다.
- Slack과 Discord는 봇에 감시 채널의 메시지 기록 읽기와 전송 권한을 부여합니다. `mentions`에 봇 멘션 문자열을 넣고(Slack 예시 `<@U0123456789>`), `ignoreAuthors`에 봇의 작성자 ID를 추가합니다. Discord에서 필요한 경우 Message Content 접근을 활성화합니다.
- Telegram은 `me`에 `@`를 뺀 봇 사용자 이름을 넣습니다. 봇마다 업데이트를 읽는 프로그램을 하나만 두고 기존 웹훅이 있으면 해제합니다. 일반 그룹 메시지를 읽어야 하면 봇의 그룹 개인정보 보호 설정을 확인합니다.
- HTTP 어댑터는 GET으로 읽으며 기본 응답은 `{ "messages": [], "cursor": "…" }`입니다. 각 메시지에는 `id`, `author`, `body`가 필요합니다. 첫 조회에서 `{cursor}`는 빈 값이며 서버가 기준 커서를 반환합니다. 전송은 기본적으로 POST로 `{ "room": "demo", "text": "…" }`를 보냅니다. JSON 필드를 바꾸려면 `paths`와 `sendPaths`를, Bearer 인증을 쓰려면 `"auth": {"header":"Authorization","scheme":"Bearer"}`를 설정합니다.

#### AI CLI 설정

| AI CLI | `agent` | `agentArgs` | `promptVia` |
| --- | --- | --- | --- |
| Codex | `codex` | `["exec","-C","{workdir}","-s","workspace-write","-"]` | `stdin` |
| Claude Code | `claude` | `["-p"]` | `stdin` |
| Gemini CLI | `gemini` | `["-p","{prompt}"]` | `arg` |
| Antigravity | `agy` | `["-p","{prompt}","--mode","accept-edits"]` | `arg` |

워커는 실행 파일을 직접 실행합니다. Windows에서 Node 기반 CLI가 `.cmd` 래퍼로만 설치되어 있다면 `agent`를 `node`로 설정하고 `agentArgs`의 첫 항목에 CLI의 JavaScript 진입점 경로를 넣습니다.

기본 호출 문자열은 `@<me>`이며 조회 간격은 90초입니다. `mentions`를 설정하면 목록의 문자열을 대소문자를 구분해 찾습니다. 최상위 `rooms`로 감시할 방 ID를 제한할 수 있습니다. 방의 첫 조회는 기존 메시지를 건너뛰며 이후 조회 위치는 `cursors.json`에 저장합니다. 상대 경로인 `workdir`과 `file.directory`는 설정 파일이 있는 폴더를 기준으로 해석합니다.

별도 설정으로 시작하려면 `npm start -- --config path/to/config.json`을 사용합니다. 해당 설정으로 직접 전송하려면 `node send.mjs --config path/to/config.json <방ID> <메시지파일>`을 실행합니다.

### 새 어댑터 만들기

`adapters/example.mjs`에서 `createAdapter(settings, context)`를 내보냅니다. `runtime.mjs`의 `adapters`에 `example: () => import('./adapters/example.mjs')`를 추가합니다. 설정 파일에 `"adapter": "example"`을 지정하고 `"example"` 블록을 채웁니다.

| 함수 | 반환값과 동작 |
| --- | --- |
| `listRooms()` | 고정된 문자열 방 ID를 사용해 `[{ id, name }]`을 반환합니다. |
| `readSince(room, cursor)` | `{ messages: [{ id, author, body }], cursor }`를 반환합니다. 메시지 필드는 문자열입니다. 첫 호출의 `cursor`는 `undefined`이며 이때 기준 커서를 반환합니다. 이후에는 새 메시지를 오래된 순서로 반환합니다. 커서는 JSON으로 저장할 수 있어야 합니다. |
| `send(room, text)` | 방에 글을 보냅니다. 직접 전송할 때는 `room.id`가 제공됩니다. |
| `setStatus(room, state)` | 선택 함수입니다. 방 상태를 `working` 또는 `idle`로 바꿉니다. |

인증값은 `context.secret('DEFAULT_ENV_NAME')`로 읽습니다. `context.request(url, options, parseJson)`을 사용하면 HTTP 요청 제한 시간과 오류 처리를 공유할 수 있습니다. [파일 어댑터](adapters/file.mjs)에서 간단한 구현을 볼 수 있습니다.

### 보안

채팅 토큰과 열쇠는 환경변수 또는 `config.json` 옆의 한 줄짜리 `key.txt`에만 저장합니다. 기본 환경변수가 우선합니다. 어댑터 설정에 `secretEnv`를 지정하면 해당 환경변수만 읽습니다.

기본 워커와 전송 CLI의 로그에는 토큰, HTTP 요청 세부 정보와 응답 본문, 채팅 본문, AI 출력이 기록되지 않습니다. AI CLI는 워커의 환경변수를 상속하며 멘션이 포함된 메시지를 받습니다. 신뢰할 수 있는 사람이 있는 방에 연결하고 AI에는 작업에 필요한 권한만 부여하세요.

### 라이선스

[MIT](LICENSE). Copyright (c) 2026 gimhyuna0221-art.
