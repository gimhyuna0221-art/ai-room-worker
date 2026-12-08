#!/usr/bin/env bash
# Experimental / Unverified setup script for All-in-One Oracle Cloud Always Free ARM VM (Ubuntu 22.04/24.04 aarch64).
# Installs: Docker Engine + Compose, binder_linux module, Redroid (ARM64 Android), ADB, Node.js 20 LTS, and ws-scrcpy (first-login remote screen).
#
# Official references:
# - Oracle Always Free ARM (Ampere A1): https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
# - Docker Engine on Ubuntu:            https://docs.docker.com/engine/install/ubuntu/
# - Redroid (Docker Android):           https://github.com/remote-android/redroid-doc
# - Android ADB:                        https://developer.android.com/tools/adb
# - Node.js / NodeSource:               https://github.com/nodesource/distributions
# - ws-scrcpy:                          https://github.com/NetrisTV/ws-scrcpy

set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
WS_SCRCPY_DIR="${WS_SCRCPY_DIR:-$HOME/ws-scrcpy}"
SKIP_SCRCPY=0
INSTALL_CLI_AI=0

usage() {
  cat <<'EOF'
Usage: ./setup.sh [options]

Options:
  --skip-scrcpy     Skip cloning/building ws-scrcpy (remote screen for first login)
  --install-cli-ai  Also install Claude Code, Codex CLI, and Gemini CLI via npm
  -h, --help        Show this help message
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --skip-scrcpy) SKIP_SCRCPY=1 ;;
    --install-cli-ai) INSTALL_CLI_AI=1 ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "[Error] Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

echo "=================================================================="
echo "[EXPERIMENTAL / 검증 안 됨] ai-room-worker All-in-One Oracle Setup"
echo "Target: Oracle Cloud Always Free ARM64 VM (Ubuntu 22.04 / 24.04)"
echo "=================================================================="

ARCH="$(uname -m)"
if [ "$ARCH" != "aarch64" ] && [ "$ARCH" != "arm64" ]; then
  echo "[Warning] Detected architecture '$ARCH' (expected aarch64/arm64 for Oracle Ampere A1)." >&2
fi

if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  if [ "${ID:-}" != "ubuntu" ]; then
    echo "[Warning] Detected OS '${ID:-unknown}'. This script is written for Ubuntu ARM." >&2
  fi
fi

# 1. Base packages & ADB (https://developer.android.com/tools/adb)
echo "[1/6] Installing base tools and ADB..."
sudo apt-get update
sudo apt-get install -y \
  ca-certificates \
  curl \
  gnupg \
  git \
  adb \
  build-essential \
  python3 \
  lsb-release

# 2. Kernel module for Redroid (https://github.com/remote-android/redroid-doc)
echo "[2/6] Preparing binder_linux kernel module for Redroid..."
KERNEL_EXTRA="linux-modules-extra-$(uname -r)"
if ! sudo apt-get install -y "$KERNEL_EXTRA"; then
  echo "[Warning] Could not install $KERNEL_EXTRA. Continuing in case binderfs is already built into the kernel." >&2
fi

if sudo modprobe binder_linux devices="binder,hwbinder,vndbinder"; then
  echo "binder_linux" | sudo tee /etc/modules-load.d/redroid.conf >/dev/null
  echo 'options binder_linux devices="binder,hwbinder,vndbinder"' | sudo tee /etc/modprobe.d/redroid.conf >/dev/null
else
  echo "[Warning] modprobe binder_linux failed. Verify /dev/binderfs or kernel support before starting Redroid." >&2
fi

# 3. Docker Engine + Compose plugin (https://docs.docker.com/engine/install/ubuntu/)
echo "[3/6] Installing Docker Engine and Docker Compose plugin..."
if ! command -v docker >/dev/null 2>&1; then
  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg

  UBUNTU_CODENAME="$(. /etc/os-release && echo "${VERSION_CODENAME:-jammy}")"
  DPKG_ARCH="$(dpkg --print-architecture)"
  echo \
    "deb [arch=${DPKG_ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME} stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null

  sudo apt-get update
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

if id -nG "$USER" | grep -qw docker; then
  DOCKER_CMD=(docker)
else
  sudo usermod -aG docker "$USER" || true
  DOCKER_CMD=(sudo docker)
fi

# 4. Node.js 20 LTS (https://github.com/nodesource/distributions)
echo "[4/6] Checking Node.js (>= 18)..."
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
  if [ "$NODE_MAJOR" -ge 18 ]; then
    NEED_NODE=0
    echo "Node.js $(node -v) is already installed."
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

# 5. Start Redroid container and connect local ADB (127.0.0.1:5555)
echo "[5/6] Starting Redroid (ARM64 Android) via Docker Compose..."
mkdir -p "$SCRIPT_DIR/data/redroid"
"${DOCKER_CMD[@]}" compose -f "$SCRIPT_DIR/docker-compose.yml" up -d

echo "Waiting for Redroid ADB (127.0.0.1:5555)..."
for _ in $(seq 1 15); do
  if adb connect 127.0.0.1:5555 >/dev/null 2>&1 && adb devices | grep -q "127.0.0.1:5555[[:space:]]*device"; then
    break
  fi
  sleep 2
done
adb devices

# 6. Prepare ws-scrcpy for first-time GUI login over SSH tunnel (https://github.com/NetrisTV/ws-scrcpy)
if [ "$SKIP_SCRCPY" -eq 0 ]; then
  echo "[6/6] Setting up ws-scrcpy in $WS_SCRCPY_DIR (for first-time login via SSH tunnel)..."
  if [ ! -d "$WS_SCRCPY_DIR/.git" ]; then
    git clone https://github.com/NetrisTV/ws-scrcpy.git "$WS_SCRCPY_DIR"
  fi
  (
    cd "$WS_SCRCPY_DIR"
    npm install
    npm run dist
  )
  cat > "$WS_SCRCPY_DIR/ws-scrcpy-local.yaml" <<'EOF'
# Bind ws-scrcpy strictly to loopback (127.0.0.1:8000).
# Access only through an SSH tunnel: ssh -L 8000:127.0.0.1:8000 ubuntu@<VM_IP>
runLocalGoogTracker: true
runLocalApplTracker: false
server:
  - secure: false
    port: 8000
    interfaces:
      - name: lo
EOF
else
  echo "[6/6] Skipping ws-scrcpy (--skip-scrcpy)."
fi

# Optional: Install CLI AIs if explicitly requested
if [ "$INSTALL_CLI_AI" -eq 1 ]; then
  echo "[Optional] Installing CLI AIs (Claude Code, Codex, Gemini CLI)..."
  sudo npm install -g @anthropic-ai/claude-code @openai/codex @google/gemini-cli
fi

cat <<EOF

==================================================================
Setup finished (EXPERIMENTAL / UNVERIFIED).

Next steps:
1) First-time app login with ws-scrcpy (SSH tunnel ONLY — never open port 8000 or 5555 publicly):
   On this VM:
     cd "$WS_SCRCPY_DIR" && WS_SCRCPY_CONFIG=./ws-scrcpy-local.yaml npm start
   On your local PC:
     ssh -L 8000:127.0.0.1:8000 ubuntu@<ORACLE_VM_IP>
   Open http://127.0.0.1:8000 in your local browser, log in, then press Ctrl+C to stop ws-scrcpy.

2) Install APKs into Redroid (if needed):
   adb -s 127.0.0.1:5555 install path/to/your-app.apk
   # Recommended for Korean ADB input (https://github.com/senzhk/ADBKeyBoard):
   adb -s 127.0.0.1:5555 install ADBKeyboard.apk
   adb -s 127.0.0.1:5555 shell ime enable com.android.adbkeyboard/.AdbIME
   adb -s 127.0.0.1:5555 shell ime set com.android.adbkeyboard/.AdbIME

3) Optional CLI AIs on the same VM:
   sudo npm install -g @anthropic-ai/claude-code   # https://docs.anthropic.com/en/docs/claude-code/overview
   sudo npm install -g @openai/codex               # https://github.com/openai/codex
   sudo npm install -g @google/gemini-cli          # https://github.com/google-gemini/gemini-cli

4) Configure ai-room-worker (CLI worker and/or ADB waker) and start:
   cd "$(dirname "$SCRIPT_DIR")/.."
   node watch.mjs --config path/to/config.json
==================================================================
EOF
