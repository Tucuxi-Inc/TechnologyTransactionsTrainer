#!/bin/zsh
# The Technology Transactions Trainer Mac app and its .dmg (M4 Task 4; shape copied from FabledKindred's scripts/build-desktop.sh).
#   1. the release .app (release-app.sh: `tauri build --bundles app`, then check-app.sh in release mode)
#   2. check-app.sh again, on the .app about to be signed: a release image never holds self-test code
#   3. signed builds only: the .app signed (hardened runtime), notarised and its ticket stapled
#   4. a .dmg (the app and an Applications link); signed builds only: signed, notarised and stapled
#
# Signing is driven by two environment variables, and the script will not call a build signed when they are absent:
#   SIGNING_IDENTITY  the Developer ID Application certificate (SHA-1 or full name).
#   NOTARY_PROFILE    a keychain profile stored with `xcrun notarytool store-credentials <name> ...`.
#   NOTARY_KEYCHAIN   optional; default ~/Library/Keychains/login.keychain-db
# Neither set: an UNSIGNED local build, named "-unsigned", not for distribution.
# Both set: a signed, notarised, stapled build. Only one set: refused, before anything is built.
# The script never prints either value; it says only that one was given.
#   usage: SIGNING_IDENTITY=... NOTARY_PROFILE=... zsh desktop/scripts/build-desktop.sh
#          zsh desktop/scripts/build-desktop.sh            unsigned
set -euo pipefail
here="${0:A:h}"
desktop="${here:h}"
repo_app="${desktop:h}/app"

if [[ -n "${SIGNING_IDENTITY:-}" && -n "${NOTARY_PROFILE:-}" ]]; then
  SIGNED=1
  echo "A signing identity and a notary profile were given: this will be a signed, notarised build." >&2
elif [[ -z "${SIGNING_IDENTITY:-}" && -z "${NOTARY_PROFILE:-}" ]]; then
  SIGNED=0
  echo "No signing identity and no notary profile: building an UNSIGNED, un-notarised app for local testing. Do not publish it." >&2
else
  if [[ -z "${SIGNING_IDENTITY:-}" ]]; then
    echo "NOTARY_PROFILE was given but SIGNING_IDENTITY was not. Set both for a signed build, or neither for an unsigned local build." >&2
  else
    echo "SIGNING_IDENTITY was given but NOTARY_PROFILE was not. Set both for a signed build, or neither for an unsigned local build." >&2
  fi
  exit 1
fi

VERSION=$(node -p "require(process.argv[1]).version" "$repo_app/package.json")
ARCH=$(uname -m)
APP="$desktop/src-tauri/target/release/bundle/macos/Technology Transactions Trainer.app"
OUT="$desktop/dist"; mkdir -p "$OUT"
if [[ $SIGNED == 1 ]]; then DMG="$OUT/TechnologyTransactionsTrainer-$VERSION-$ARCH.dmg"; else DMG="$OUT/TechnologyTransactionsTrainer-$VERSION-$ARCH-unsigned.dmg"; fi

# /usr/bin first, for the build only: a python.org Python ships its own `xattr` without -r, and Tauri's bundler needs the system one.
PATH="/usr/bin:$HOME/.cargo/bin:$PATH" "$here/release-app.sh" >&2
# The release check again on the very .app that goes into the image, before anything is signed.
"$here/check-app.sh" "$APP" >&2

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
KEYCHAIN="${NOTARY_KEYCHAIN:-$HOME/Library/Keychains/login.keychain-db}"
# A timestamped codesign: up to 4 tries, waiting 15, 30 and 60 s between them (TTT_SIGN_RETRY_WAITS overrides the waits; the test sets
# them to 0). Retried only when codesign says the timestamp service is not available; any other error stops at once. Output is
# shown with the identity masked, so it is never printed.
sign_with_retry() {
  local -a waits=(${=TTT_SIGN_RETRY_WAITS:-15 30 60}); local try=1 out rc=0
  while true; do
    rc=0; out=$(codesign "$@" 2>&1) || rc=$?
    [[ -n "$out" ]] && print -r -- "${out//$SIGNING_IDENTITY/<identity>}" >&2
    [[ $rc == 0 ]] && return 0
    if [[ "$out" == *[Tt][Ii][Mm][Ee][Ss][Tt][Aa][Mm][Pp]" "[Ss][Ee][Rr][Vv][Ii][Cc][Ee]" "[Ii][Ss]" "[Nn][Oo][Tt]" "[Aa][Vv][Aa][Ii][Ll][Aa][Bb][Ll][Ee]* ]]; then
      if (( try < 4 )); then
        echo "Apple's timestamp service is not available (try $try of 4); waiting ${waits[try]} s." >&2
        sleep "${waits[try]}"; try=$((try+1)); continue
      fi
      echo "Signing failed on every one of 4 tries because Apple's timestamp service was not available. Nothing is wrong with the certificate. Rerunning this script is safe: an .app already signed and stapled is not signed again." >&2
    fi
    return $rc
  done
}
notarize() { xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --keychain "$KEYCHAIN" --wait; }

if [[ $SIGNED == 1 ]]; then
  # A rerun is safe: an .app that already verifies and carries a stapled ticket is left as it is (skipped, not re-signed).
  if codesign --verify --strict "$APP" >/dev/null 2>&1 && xcrun stapler validate "$APP" >/dev/null 2>&1; then
    echo "The .app is already signed and stapled (codesign --verify and stapler validate pass): not signing it again." >&2
  else
    sign_with_retry --force --options runtime --timestamp --sign "$SIGNING_IDENTITY" "$APP"
    codesign --verify --strict --verbose=2 "$APP"
    ZIP="$STAGE/app.zip"; ditto -c -k --keepParent "$APP" "$ZIP"; notarize "$ZIP"; rm -f "$ZIP"
    xcrun stapler staple "$APP" >/dev/null
  fi
fi

IMG="$STAGE/image"; mkdir -p "$IMG"; cp -R "$APP" "$IMG/"   # after stapling: the staged copy carries the ticket
ln -s /Applications "$IMG/Applications"
# size the image explicitly: hdiutil's own estimate for -srcfolder can come up short ("No space left on device")
SIZE_MB=$(( $(du -sm "$IMG" | cut -f1) * 5 / 4 + 20 ))
rm -f "$DMG"
hdiutil create -volname "Technology Transactions Trainer" -srcfolder "$IMG" -size "${SIZE_MB}m" -ov -format UDZO "$DMG" >/dev/null

if [[ $SIGNED == 1 ]]; then
  sign_with_retry --sign "$SIGNING_IDENTITY" --timestamp "$DMG"
  notarize "$DMG"; xcrun stapler staple "$DMG" >/dev/null
  echo "SIGNED and NOTARISED: $DMG"
else
  echo "UNSIGNED (not for distribution): $DMG"
fi
echo "sha256 $(shasum -a 256 "$DMG" | cut -d' ' -f1)  $(wc -c < "$DMG" | tr -d ' ') bytes  version $VERSION"
