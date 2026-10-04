#!/usr/bin/env bash
# Installs (or removes with --uninstall) a desktop launcher for this checkout.
set -euo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
DESKTOP_FILE="$DATA_HOME/applications/prismquill-md.desktop"
ICON_FILE="$DATA_HOME/icons/hicolor/512x512/apps/prismquill-md.png"

refresh_caches() {
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$DATA_HOME/applications" >/dev/null 2>&1 || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -f -t "$DATA_HOME/icons/hicolor" >/dev/null 2>&1 || true
  fi
}

if [[ "${1:-}" == "--uninstall" ]]; then
  rm -f "$DESKTOP_FILE" "$ICON_FILE"
  refresh_caches
  echo "Removed the PrismQuill MD desktop launcher."
  exit 0
fi

mkdir -p "$(dirname "$DESKTOP_FILE")" "$(dirname "$ICON_FILE")"
install -m 0644 "$APP_DIR/build-resources/icon.png" "$ICON_FILE"

cat > "$DESKTOP_FILE" <<DESKTOP
[Desktop Entry]
Type=Application
Name=PrismQuill MD
GenericName=Markdown Editor
Comment=Local-first Markdown library, reader, and editor
Exec="$APP_DIR/bin/prismquill-md" %F
Icon=prismquill-md
Terminal=false
StartupWMClass=prismquill-md
MimeType=text/markdown;text/x-markdown;
Categories=Utility;TextEditor;
Keywords=markdown;md;notes;editor;
StartupNotify=true
DESKTOP
chmod 0644 "$DESKTOP_FILE"
refresh_caches

echo "Installed $DESKTOP_FILE"
echo "PrismQuill MD now appears in your applications menu and under Open With for Markdown files."
echo "To make it the default Markdown app, run:"
echo "  xdg-mime default prismquill-md.desktop text/markdown"
