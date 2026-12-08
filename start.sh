#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[오류 / Error] Node.js 18 이상이 설치되어 있지 않습니다." >&2
  echo "Node.js 18 or later is required: https://nodejs.org/" >&2
  exit 1
fi

HAS_CONFIG=0
for arg in "$@"; do
  if [ "$arg" = "--config" ]; then
    HAS_CONFIG=1
    break
  fi
done

if [ "$HAS_CONFIG" -eq 0 ] && [ ! -f "config.json" ]; then
  echo "config.json이 없어 설치 마법사를 실행합니다..."
  echo "config.json not found. Running setup wizard..."
  node setup.mjs
fi

echo "ai-room-worker를 시작합니다. 종료하려면 Ctrl+C를 누르세요."
echo "Starting ai-room-worker. Press Ctrl+C to stop."
exec node watch.mjs "$@"
