#!/usr/bin/env bash
# Builds a test .app of the Mac app that can drive itself (M4 Task 3). Test builds only, and never in place of the release ones:
#   the page:  the app built with VITE_E2E=1 (the scripted provider, which makes no call) and VITE_MAC_SELFTEST=1 (the drive,
#              app/src/platform/mac-selftest.ts), under the Mac page's policy, into app/dist-selftest (never dist-desktop);
#   the Mac:   cargo feature `selftest` (src/selftest.rs), into its own target folder (src-tauri/target/selftest);
#   the .app:  identifier com.tucuxi.technologytransactionstrainer.selftest-<suffix>, so its WebView data is its own and the real
#              app's is never touched; productName "TTT Self-Test"; the version given. The self-test commands are granted by an
#              inline capability passed here, never by capabilities/.
# Usage: selftest-build.sh <suffix> <version> <out-dir>
# Prints the built .app's path as its last line. The .app is copied to <out-dir>/TTT Self-Test.app.
set -euo pipefail

if [ $# -ne 3 ]; then
  echo "usage: $0 <suffix> <version> <out-dir>" >&2
  exit 2
fi
suffix=$1
version=$2
out=$3
case "$suffix" in
  '' | *[!a-z0-9-]*) echo "the suffix must be lower-case letters, digits and '-': $suffix" >&2; exit 2 ;;
esac

desktop="$(cd "$(dirname "$0")/.." && pwd)"
app="$(cd "$desktop/../app" && pwd)"
identifier="com.tucuxi.technologytransactionstrainer.selftest-$suffix"
product="TTT Self-Test"
target="$desktop/src-tauri/target/selftest"
mkdir -p "$out"

# The page.
(cd "$app" && VITE_E2E=1 VITE_MAC_SELFTEST=1 npx vite build --mode desktop --outDir dist-selftest --emptyOutDir --logLevel error)
# Never build from a page that lacks the drive: it would launch, do nothing, and the check would wait for nothing.
if ! grep -rqF 'ttt-mac-selftest-9b4e' "$app/dist-selftest/assets"; then
  echo "FAIL: app/dist-selftest holds no self-test drive" >&2
  exit 1
fi

# The configuration merged over tauri.conf.json (a JSON merge patch: null removes the release build's page command).
conf="$out/selftest.conf.json"
cat > "$conf" <<JSON
{
  "identifier": "$identifier",
  "productName": "$product",
  "version": "$version",
  "build": { "beforeBuildCommand": null, "frontendDist": "../../app/dist-selftest" },
  "app": {
    "security": {
      "capabilities": [
        "default",
        {
          "identifier": "selftest",
          "description": "Test builds only: the self-test drive's four commands.",
          "windows": ["main"],
          "permissions": ["allow-selftest-mode", "allow-selftest-say", "allow-selftest-quit", "allow-selftest-step"]
        }
      ]
    }
  }
}
JSON

# The same PATH as build-desktop.sh: /usr/bin first (Tauri's bundler needs the system `xattr`), and cargo found even when
# ~/.cargo/bin is not on the inherited PATH.
(cd "$desktop" && PATH="/usr/bin:$HOME/.cargo/bin:$PATH" CARGO_TARGET_DIR="$target" npx tauri build --bundles app --features selftest --config "$conf" >"$out/tauri-build.log" 2>&1) || {
  tail -30 "$out/tauri-build.log" >&2
  echo "FAIL: the self-test build failed (log: $out/tauri-build.log)" >&2
  exit 1
}

built="$target/release/bundle/macos/$product.app"
plist="$built/Contents/Info.plist"
got_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")
got_version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")
if [ "$got_id" != "$identifier" ] || [ "$got_version" != "$version" ]; then
  echo "FAIL: built $got_id $got_version, not $identifier $version" >&2
  exit 1
fi
rm -rf "$out/$product.app"
ditto "$built" "$out/$product.app"
echo "built $identifier $version"
echo "$out/$product.app"
