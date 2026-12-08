#!/usr/bin/env bash
# The bundle check of a built Mac .app (M4 Task 3): a release .app holds no self-test code, and is the release identifier.
#   check-app.sh <path-to.app>                    the release check: fails if the binary names any self-test command, the
#                                                 self-test's launch variable or the drive's marker, or if the identifier is not
#                                                 com.tucuxi.technologytransactionstrainer;
#   check-app.sh <path-to.app> --expect-selftest  the same search on a test build, which must find every one of them (so the
#                                                 search is shown to see what it looks for).
# The page's own files are embedded compressed, so they are checked before embedding: by scripts/check-bundle.mjs on
# app/dist-desktop (the release build's beforeBuildCommand) and by src-tauri/tests/privacy.rs on the bundled assets.
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ] || { [ $# -eq 2 ] && [ "$2" != --expect-selftest ]; }; then
  echo "usage: $0 <path-to.app> [--expect-selftest]" >&2
  exit 2
fi
bundle=$1
expect_selftest=${2:-}
plist="$bundle/Contents/Info.plist"
[ -f "$plist" ] || { echo "FAIL: $bundle has no Contents/Info.plist" >&2; exit 1; }
exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist")
bin="$bundle/Contents/MacOS/$exe"
[ -f "$bin" ] || { echo "FAIL: $bundle has no binary $exe" >&2; exit 1; }
identifier=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")

has() { LC_ALL=C grep -aqF -- "$1" "$bin"; }

# Never pass by looking at nothing: the app's own command names must be found the same way.
for own in native_fetch native_cancel key_commit open_outside save_file save_document; do
  has "$own" || { echo "FAIL: the binary does not name the app's own command $own, so this search cannot see command names" >&2; exit 1; }
done

# With the self-test build's own Keychain service (keychain.rs under the `selftest` feature).
forbidden=(selftest_mode selftest_say selftest_quit selftest_step TTT_MAC_SELFTEST ttt-selftest: ttt-mac-selftest-9b4e com.tucuxi.technologytransactionstrainer.selftest)
found=()
for f in "${forbidden[@]}"; do
  if has "$f"; then found+=("$f"); fi
done

if [ "$expect_selftest" = --expect-selftest ]; then
  # The drive's marker is the page's, embedded compressed: it cannot be seen in the binary, so it is not expected there.
  for f in selftest_mode selftest_say selftest_quit selftest_step TTT_MAC_SELFTEST ttt-selftest: com.tucuxi.technologytransactionstrainer.selftest; do
    has "$f" || { echo "FAIL: the test build's binary does not name $f, so the release check could not see it" >&2; exit 1; }
  done
  echo "check-app: the test build $identifier names the self-test (${#found[@]} of ${#forbidden[@]} looked-for strings found), as a test build must"
  exit 0
fi

fail=0
if [ ${#found[@]} -gt 0 ]; then
  echo "FAIL: $bundle holds self-test code: ${found[*]}" >&2
  fail=1
fi
if [ "$identifier" != com.tucuxi.technologytransactionstrainer ]; then
  echo "FAIL: $bundle's identifier is $identifier, not com.tucuxi.technologytransactionstrainer" >&2
  fail=1
fi
[ $fail -eq 0 ] || exit 1
echo "check-app: $identifier holds no self-test code (none of ${#forbidden[@]} strings; the app's own 6 command names found)"
