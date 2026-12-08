#!/usr/bin/env bash
# Sign & (opsional) notarize Sentry Bot.app untuk macOS.
#
# Kenapa skrip ini ada:
#   Tauri menandatangani binary utama secara ad-hoc SEBELUM bundling, sehingga
#   sidecar (`sentry-bot-server`) dan Resources tidak tercakup. Akibatnya
#   `spctl` menolak dengan "code has no resources but signature indicates they
#   must be present". Skrip ini menandatangani ulang seluruh bundle dari dalam
#   ke luar, sesuai urutan yang benar.
#
# Mode:
#   --identity "Developer ID Application: Nama (TEAMID)"  → signing penuh
#   (tanpa --identity)                                    → ad-hoc
#   --notarize                                            → kirim ke Apple (butuh identity + kredensial)
#
# Pemakaian:
#   ./scripts/sign-macos.sh "path/to/Sentry Bot.app"
#   ./scripts/sign-macos.sh "path/to/Sentry Bot.app" --identity "Developer ID Application: ..." --notarize
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENTITLEMENTS="$SCRIPT_DIR/../apps/desktop/src-tauri/entitlements.plist"

APP_PATH="${1:-}"
if [ -z "$APP_PATH" ] || [ ! -d "$APP_PATH" ]; then
  echo "usage: sign-macos.sh <Sentry Bot.app> [--identity <id>] [--notarize]" >&2
  exit 1
fi
shift || true

IDENTITY="-"
NOTARIZE=false
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="$2"; shift 2 ;;
    --notarize) NOTARIZE=true; shift ;;
    *) echo "argumen tidak dikenal: $1" >&2; exit 1 ;;
  esac
done

echo "[sign] bundle : $APP_PATH"
echo "[sign] identity: $IDENTITY"

# 1. Tanda tangani semua Mach-O di dalam bundle, dari yang paling dalam.
#    Sidecar punya entitlements sendiri (butuh akses jaringan lokal).
# Sidecar Bun WAJIB memakai entitlements JIT: hardened runtime tanpa
# `allow-jit` membuat Bun mati dengan "Ran out of executable memory".
SIDECAR="$APP_PATH/Contents/MacOS/sentry-bot-server"
if [ -f "$SIDECAR" ]; then
  echo "[sign] sidecar: sentry-bot-server (dengan entitlements JIT)"
  codesign --force --timestamp --options runtime \
    --entitlements "$ENTITLEMENTS" --sign "$IDENTITY" "$SIDECAR"
fi

# Framework/dylib apa pun di dalam bundle.
while IFS= read -r -d '' item; do
  codesign --force --timestamp --options runtime --sign "$IDENTITY" "$item"
done < <(find "$APP_PATH/Contents" \( -name "*.dylib" -o -name "*.so" \) -print0 2>/dev/null || true)

# 2. Tanda tangani bundle utama (terakhir, mencakup Resources).
echo "[sign] app bundle"
codesign --force --timestamp --options runtime \
  --entitlements "$ENTITLEMENTS" --sign "$IDENTITY" "$APP_PATH"

# 2b. Uji cepat: sidecar harus bisa start & keluar dalam 5 detik.
echo "[smoke] menjalankan sidecar"
SMOKE_LOG="/tmp/sentry-sidecar-smoke.log"
if "$SIDECAR" >"$SMOKE_LOG" 2>&1 & then
  SMOKE_PID=$!
  sleep 4
  if grep -qi "out of executable memory" "$SMOKE_LOG"; then
    echo "[smoke] GAGAL: sidecar tidak bisa alokasi memori eksekusi" >&2
    sed 's/^/       /' "$SMOKE_LOG" >&2
    kill "$SMOKE_PID" 2>/dev/null || true
    exit 1
  fi
  kill "$SMOKE_PID" 2>/dev/null || true
  wait "$SMOKE_PID" 2>/dev/null || true
  echo "[smoke] sidecar berjalan normal"
fi

# 3. Verifikasi keras: signature harus lolos pemeriksaan mendalam.
echo "[verify] codesign --verify --deep --strict"
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

echo "[verify] spctl"
if spctl -a -vv "$APP_PATH" 2>&1 | tee /tmp/sentry-spctl.log | grep -q accepted; then
  echo "[verify] Gatekeeper: accepted"
else
  # Ad-hoc memang tidak akan "accepted" oleh Gatekeeper; itu normal.
  echo "[verify] Gatekeeper menolak (normal untuk ad-hoc). Detail:"
  sed 's/^/         /' /tmp/sentry-spctl.log || true
fi

# 4. Notarization (opsional, butuh Developer ID + kredensial Apple).
if [ "$NOTARIZE" = true ]; then
  if [ "$IDENTITY" = "-" ]; then
    echo "[notarize] butuh --identity 'Developer ID Application: ...'" >&2
    exit 1
  fi
  ZIP="/tmp/sentry-notarize-$(date +%s).zip"
  echo "[notarize] membuat arsip → $ZIP"
  ditto -c -k --keepParent "$APP_PATH" "$ZIP"

  echo "[notarize] mengirim ke Apple (butuh APPLE_ID / APPLE_TEAM_ID / APPLE_APP_PASSWORD)"
  xcrun notarytool submit "$ZIP" \
    --apple-id "${APPLE_ID:?set APPLE_ID}" \
    --team-id "${APPLE_TEAM_ID:?set APPLE_TEAM_ID}" \
    --password "${APPLE_APP_PASSWORD:?set APPLE_APP_PASSWORD}" \
    --wait

  echo "[notarize] staple tiket ke bundle"
  xcrun stapler staple "$APP_PATH"
  spctl -a -vv "$APP_PATH" || true
fi

echo "[sign] selesai"
