#!/usr/bin/env bash
# Bangun paket distribusi macOS: .app → sign → .dmg.
#
# Urutan ini penting dan mudah salah:
#   1. `tauri build --bundles app` menghasilkan .app (belum di-sign benar)
#   2. `sign-macos.sh` menandatangani sidecar + bundle  ← HARUS sebelum DMG
#   3. DMG dibuat dari .app yang SUDAH di-sign
#
# Kalau DMG dibuat sebelum signing, penerima akan mendapat app dengan signature
# tidak lengkap dan `spctl` menolak dengan "code has no resources…".
#
# Pemakaian:
#   ./scripts/package-macos.sh
#   ./scripts/package-macos.sh --identity "Developer ID Application: …"
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_NAME="Sentry Bot"
TARGET="aarch64-apple-darwin"
BUNDLE_DIR="$ROOT/apps/desktop/src-tauri/target/$TARGET/release/bundle"

IDENTITY="-"
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="$2"; shift 2 ;;
    *) echo "argumen tidak dikenal: $1" >&2; exit 1 ;;
  esac
done

OUT_DIR="$ROOT/dist"
mkdir -p "$OUT_DIR"

echo "[package] 1/4 build web + server"
cd "$ROOT"
bun run --cwd "$ROOT" build:web >/dev/null
bun run --cwd "$ROOT/apps/server" build:darwin-arm64 >/dev/null

echo "[package] 2/4 build .app"
cd "$ROOT/apps/desktop"
export PATH="$HOME/.cargo/bin:$PATH"
bun run tauri build --target "$TARGET" --bundles app 2>&1 | tail -2

APP="$BUNDLE_DIR/macos/$APP_NAME.app"
if [ ! -d "$APP" ]; then
  echo "[package] gagal: $APP tidak ada" >&2
  exit 1
fi

echo "[package] 3/4 sign (identity: $IDENTITY)"
"$SCRIPT_DIR/sign-macos.sh" "$APP" --identity "$IDENTITY"

echo "[package] 4/4 buat .dmg"
STAGING="$(mktemp -d)"
cp -R "$APP" "$STAGING/"
# Symlink Applications supaya user bisa drag-and-drop saat memasang.
ln -s /Applications "$STAGING/Applications"

VERSION="$(node -p "require('$ROOT/package.json').version" 2>/dev/null || echo "0.1.0")"
DMG="$OUT_DIR/SentryBot-$VERSION-arm64.dmg"
rm -f "$DMG"
hdiutil create \
  -volname "$APP_NAME" \
  -srcfolder "$STAGING" \
  -ov -format UDZO \
  "$DMG" >/dev/null
rm -rf "$STAGING"

# Tanda tangani DMG juga (tidak wajib, tapi membuat unduhan lebih meyakinkan).
if [ "$IDENTITY" != "-" ]; then
  codesign --force --sign "$IDENTITY" "$DMG"
fi

echo "[package] selesai: $DMG ($(du -h "$DMG" | cut -f1))"
echo
echo "Catatan untuk pengguna (signing ad-hoc):"
echo "  xattr -dr com.apple.quarantine \"/Applications/$APP_NAME.app\""
echo "Atau klik kanan → Open saat pertama kali membuka."
