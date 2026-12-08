# GitHub Actions Coding Agent Workflows (PC-Free)

Wake a coding agent inside your GitHub repository directly from a chat room `@mention` — **no always-on PC required**.

```
Chat Room (@mention)
  └─▶ Cloudflare Worker (Cron 1m or Webhook)
        └─▶ GitHub repository_dispatch (event_type: ai-room-mention)
              └─▶ GitHub Actions (Claude Code / Codex / Gemini CLI)
                    └─▶ Reads repo, works, posts reply back to chat room
```

[한국어](#한국어)

## Workflows

Pick one workflow and copy it to `.github/workflows/` in the repository where the agent should work:

| Workflow file | Official Action | Required GitHub Secret |
| --- | --- | --- |
| [claude-code-room-agent.yml](claude-code-room-agent.yml) | `anthropics/claude-code-action@v1` | `ANTHROPIC_API_KEY` |
| [codex-room-agent.yml](codex-room-agent.yml) | `openai/codex-action@v1` | `OPENAI_API_KEY` |
| [gemini-cli-room-agent.yml](gemini-cli-room-agent.yml) | `google-github-actions/run-gemini-cli@v0` | `GEMINI_API_KEY` |

## Setup

1. Copy your chosen `.yml` file into `.github/workflows/` in your target repository.
2. In your GitHub repository **Settings → Secrets and variables → Actions**:
   - **Secrets**: add your AI key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`) and `REPLY_AUTH_TOKEN` (your chat server key/token).
   - **Variables**: add `REPLY_URL` (for example `https://rooms.example.com/api/ext/send` for Secretary Room), optional `REPLY_AUTH_HEADER` (default `authorization`; use `x-key` for Secretary Room), and optional `REPLY_TEXT_FIELD` (default `body`; use `text` for generic HTTP/Slack).
3. In your Cloudflare Worker ([examples/cloudflare-worker/](../cloudflare-worker/)):
   - Set `WAKE_MODE = "github"` and `GITHUB_REPO = "owner/repo"`.
   - Add `GITHUB_TOKEN` (Fine-grained PAT with `Contents: Read and write` on that repository) to **Workers Secrets**.

## Security

- Never interpolate `${{ github.event.client_payload.* }}` directly inside shell `run:` commands; these examples pass payload fields through `env:` and Node.js to avoid command injection.
- Connect only trusted chat rooms, since `@mention` messages trigger code-capable agents in the target repository.
- Keep all keys in GitHub Actions Secrets and Workers Secrets only.

---

## 한국어

PC를 켜 두지 않고도 채팅방 `@멘션`으로 GitHub 저장소 안의 코딩 에이전트를 깨우는 GitHub Actions 워크플로 예시입니다.

```
채팅방 (@멘션)
  └─▶ Cloudflare Worker (1분 Cron 또는 웹훅)
        └─▶ GitHub repository_dispatch (event_type: ai-room-mention)
              └─▶ GitHub Actions (Claude Code / Codex / Gemini CLI 공식 액션)
                    └─▶ 저장소 작업 후 채팅방으로 답장 전송
```

### 워크플로 목록

원하는 에이전트 파일 하나를 작업할 저장소의 `.github/workflows/` 폴더로 복사하세요.

| 워크플로 파일 | 공식 GitHub Action | 필요한 GitHub Secret |
| --- | --- | --- |
| [claude-code-room-agent.yml](claude-code-room-agent.yml) | `anthropics/claude-code-action@v1` | `ANTHROPIC_API_KEY` |
| [codex-room-agent.yml](codex-room-agent.yml) | `openai/codex-action@v1` | `OPENAI_API_KEY` |
| [gemini-cli-room-agent.yml](gemini-cli-room-agent.yml) | `google-github-actions/run-gemini-cli@v0` | `GEMINI_API_KEY` |

### 설정 방법

1. 위 파일 중 하나를 에이전트가 일할 저장소의 `.github/workflows/`에 복사합니다.
2. GitHub 저장소의 **Settings → Secrets and variables → Actions**에서 등록합니다:
   - **Secrets**: AI 키(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` 중 1개)와 채팅방 전송용 `REPLY_AUTH_TOKEN`
   - **Variables**: `REPLY_URL`(예: Secretary Room은 `https://rooms.example.com/api/ext/send`), 필요 시 `REPLY_AUTH_HEADER`(기본값 `authorization`, Secretary Room은 `x-key`), `REPLY_TEXT_FIELD`(기본값 `body`, 일반 HTTP/Slack은 `text`)
3. Cloudflare Worker([examples/cloudflare-worker/](../cloudflare-worker/))에서:
   - 변수 `WAKE_MODE = "github"`, `GITHUB_REPO = "owner/repo"`를 설정합니다.
   - Workers Secrets에 `GITHUB_TOKEN`(해당 저장소 `Contents: Read and write` 권한 Fine-grained PAT)을 추가합니다.

### 보안 주의

- 채팅 메시지는 신뢰할 수 없는 외부 입력이므로 셸 `run:` 안에 `${{ github.event.client_payload.* }}`를 직접 끼워 넣지 않고 `env:`와 Node.js를 거쳐 파일로 저장합니다.
- 저장소 수정 권한을 가진 에이전트가 실행되므로 신뢰할 수 있는 구성원이 있는 방에만 연결하세요.
- 모든 키는 GitHub Actions Secrets와 Cloudflare Workers Secrets에만 보관하세요.
