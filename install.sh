#!/usr/bin/env bash
# One-step install from a source checkout: dependencies, build, and desktop launcher with icon.
#   ./install.sh              install
#   ./install.sh --uninstall  remove the launcher (and AppArmor profile, if one was added)
set -euo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$APP_DIR"
PROFILE=/etc/apparmor.d/prismquill-md

step() { printf '\n\033[1;35m==>\033[0m \033[1m%s\033[0m\n' "$1"; }
fail() { printf '\033[1;31merror:\033[0m %s\n' "$1" >&2; exit 1; }

if [[ "${1:-}" == "--uninstall" ]]; then
  bash scripts/install-desktop.sh --uninstall
  if [[ -f "$PROFILE" ]]; then
    echo "Removing the AppArmor profile (needs sudo)…"
    sudo apparmor_parser -R "$PROFILE" 2>/dev/null || true
    sudo rm -f "$PROFILE"
  fi
  exit 0
fi

[[ "$(uname -s)" == "Linux" ]] || fail "This installer sets up a Linux desktop launcher. On other systems run: npm ci && npm run build && npm start"

step "Checking Node.js"
command -v node >/dev/null 2>&1 || fail "Node.js 22.12 or newer is required: https://nodejs.org/"
command -v npm >/dev/null 2>&1 || fail "npm is required (it ships with Node.js)."
node -e '
  const [major, minor] = process.versions.node.split(".").map(Number)
  if (major < 22 || (major === 22 && minor < 12)) { console.error(`Found Node.js ${process.versions.node}; 22.12 or newer is required.`); process.exit(1) }
' || fail "Please upgrade Node.js."
echo "Node.js $(node --version)"

step "Installing dependencies"
npm ci
# Electron fetches its binary lazily on first run; download it now so the first launch is instant.
[[ -f node_modules/electron/path.txt ]] || node node_modules/electron/install.js

step "Building the interface"
npm run build

ELECTRON_BIN="$APP_DIR/node_modules/electron/dist/electron"
if [[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" == "1" ]]; then
  step "Allowing Electron's sandbox"
  echo "This system restricts unprivileged user namespaces (Ubuntu 24.04+ default), which Electron's"
  echo "security sandbox needs. A small AppArmor profile for this checkout's Electron binary fixes that:"
  echo "  $PROFILE  ->  $ELECTRON_BIN"
  read -r -p "Install it now with sudo? [Y/n] " answer
  if [[ ! "$answer" =~ ^[Nn] ]]; then
    sudo tee "$PROFILE" >/dev/null <<PROFILE_BODY
abi <abi/4.0>,
include <tunables/global>

profile prismquill-md "$ELECTRON_BIN" flags=(unconfined) {
  userns,

  include if exists <local/prismquill-md>
}
PROFILE_BODY
    sudo apparmor_parser -r "$PROFILE"
    echo "AppArmor profile installed."
  else
    echo "Skipped. PrismQuill will fail to start until the profile is installed (re-run ./install.sh)."
  fi
fi

step "Adding the desktop launcher and icon"
bash scripts/install-desktop.sh

printf '\n\033[1;32mPrismQuill MD is installed.\033[0m Open it from your applications menu, or run:\n  %s/bin/prismquill-md [file-or-folder]\n' "$APP_DIR"
