#!/bin/zsh
# build-desktop.sh's own test (M4 Task 4). It copies the script into a throwaway tree beside stub release-app.sh and check-app.sh and a
# fake .app, and puts stub codesign, xcrun, hdiutil, ditto and spctl first on PATH, so nothing is built and nothing is really signed.
# Each stub logs its calls to one file (the identity and profile values are replaced there by <ID> and <PROFILE>, so the log is never
# a place the values are kept). Run: zsh desktop/scripts/build-desktop.test.sh
set -uo pipefail
src="${0:A:h}/build-desktop.sh"
root=$(mktemp -d); trap 'rm -rf "$root"' EXIT
ID="SENTINEL-IDENTITY-7c41e9"; PROF="SENTINEL-PROFILE-b2d805"
pass=0; fail=0
ok()  { pass=$((pass+1)); echo "ok   $1"; }
bad() { fail=$((fail+1)); echo "FAIL $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

new_tree() {  # a fresh tree under $root/$1; sets T, LOG, STUBS
  T="$root/$1"; LOG="$T/calls.log"; STUBS="$T/stubs"
  mkdir -p "$T/tech/desktop/scripts" "$T/tech/app" "$STUBS" "$T/tech/desktop/src-tauri/target/release/bundle/macos/Technology Transactions Trainer.app/Contents"
  : > "$LOG"
  cp "$src" "$T/tech/desktop/scripts/build-desktop.sh"
  echo '{"version":"0.9.0"}' > "$T/tech/app/package.json"
  cat > "$T/tech/desktop/scripts/release-app.sh" <<EOF
#!/bin/zsh
echo "release-app" >> "$LOG"
EOF
  cat > "$T/tech/desktop/scripts/check-app.sh" <<EOF
#!/bin/zsh
echo "check-app \${1:t}" >> "$LOG"
[[ -n "\${FAKE_CHECK_FAIL:-}" ]] && { echo "FAIL: holds self-test code" >&2; exit 1; }
exit 0
EOF
  # every stub redacts the two sentinels before logging
  cat > "$STUBS/redact" <<EOF
#!/bin/zsh
print -r -- "\$*" | sed -e "s/$ID/<ID>/g" -e "s/$PROF/<PROFILE>/g"
EOF
  # codesign: a signing call (--sign) fails FAKE_TS_FAILS times with the timestamp phrase, or always with another error when FAKE_OTHER_ERR
  cat > "$STUBS/codesign" <<EOF
#!/bin/zsh
echo "codesign \$("$STUBS/redact" "\$@")" >> "$LOG"
if [[ "\$*" == *--sign* ]]; then
  n=\$(( \$(cat "$T/sign-count" 2>/dev/null || echo 0) + 1 )); echo \$n > "$T/sign-count"
  [[ -n "\${FAKE_OTHER_ERR:-}" ]] && { echo "error: the identity \${@[(r)$ID]} cannot be used" >&2; exit 1; }
  (( n <= \${FAKE_TS_FAILS:-0} )) && { echo "\$1: The timestamp service is not available." >&2; exit 1; }
fi
exit 0
EOF
  for tool in xcrun ditto spctl; do
    cat > "$STUBS/$tool" <<EOF
#!/bin/zsh
echo "$tool \$("$STUBS/redact" "\$@")" >> "$LOG"
[[ "$tool" == xcrun && "\$2" == submit && -n "\${FAKE_NOTARY_FAIL:-}" ]] && { echo "notary rejected" >&2; exit 1; }
[[ "$tool" == xcrun && "\$2" == validate && -z "\${FAKE_APP_SIGNED:-}" ]] && exit 1
if [[ "$tool" == ditto ]]; then : > "\${@[-1]}"; fi
exit 0
EOF
  done
  cat > "$STUBS/hdiutil" <<EOF
#!/bin/zsh
echo "hdiutil \$("$STUBS/redact" "\$@")" >> "$LOG"
# the folder the image is made from: what is in it
for ((i=1;i<=\$#;i++)); do [[ "\${@[i]}" == -srcfolder ]] && src="\${@[i+1]}"; done
echo "hdiutil-holds \$(ls "\$src" | tr '\n' ' ') appdir=\$([[ -d "\$src/Technology Transactions Trainer.app" ]] && echo yes) link=\$(readlink "\$src/Applications")" >> "$LOG"
echo fake > "\${@[-1]}"
EOF
  chmod +x "$STUBS"/* "$T/tech/desktop/scripts/"*.sh
}

nodmg() { [[ -z "$(print -l "$T"/tech/desktop/dist/*.dmg(N))" ]]; }
run() {  # run <env assignments...>: runs the copy, output to $T/out
  ( cd "$T" && env PATH="$STUBS:$PATH" "$@" zsh "$T/tech/desktop/scripts/build-desktop.sh" ) > "$T/out" 2>&1
  RC=$?
}

# 1. Neither variable: an unsigned build, named and labelled unsigned, with no signing call of any kind.
new_tree unsigned; run FAKE=1
check "unsigned: exits 0" '[[ $RC == 0 ]]'
check "unsigned: the image is named -unsigned and exists" '[[ -f "$T/tech/desktop/dist/TechnologyTransactionsTrainer-0.9.0-$(uname -m)-unsigned.dmg" ]]'
check "unsigned: says UNSIGNED and never SIGNED or NOTARISED" 'grep -q "^UNSIGNED" "$T/out" && ! grep -Eq "^SIGNED|NOTARISED:" "$T/out"'
check "unsigned: no codesign, no notarytool, no stapler, no spctl" '! grep -Eq "^(codesign|xcrun|ditto|spctl)" "$LOG"'
check "unsigned: the image holds the app and an Applications link to /Applications" 'grep -q "appdir=yes link=/Applications" "$LOG" && grep -q "hdiutil-holds .*Applications" "$LOG"'

# 2. Only one variable: refused before anything is built.
for which in id prof; do
  new_tree "one-$which"
  if [[ $which == id ]]; then run SIGNING_IDENTITY="$ID"; else run NOTARY_PROFILE="$PROF"; fi
  check "only $which given: refused (non-zero)" '[[ $RC != 0 ]]'
  check "only $which given: nothing built, signed or imaged" '! grep -Eq "release-app|check-app|codesign|xcrun|hdiutil" "$LOG" && [[ ! -d "$T/tech/desktop/dist" || -z "$(ls "$T/tech/desktop/dist")" ]]'
  check "only $which given: the message names the missing variable and not the value" 'grep -q "Set both" "$T/out" && ! grep -Fq "$ID" "$T/out" && ! grep -Fq "$PROF" "$T/out"'
done

# 3. Both variables: signed, notarised, stapled; the values appear nowhere in output or in what the build leaves behind.
new_tree signed; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF"
check "signed: exits 0 and says SIGNED and NOTARISED on a name without -unsigned" '[[ $RC == 0 ]] && grep -q "^SIGNED and NOTARISED: .*TechnologyTransactionsTrainer-0.9.0-$(uname -m).dmg" "$T/out"'
check "signed: the app is signed with hardened runtime using the identity" 'grep -q "^codesign --force --options runtime --timestamp --sign <ID> Technology Transactions Trainer.app\|^codesign --force --options runtime --timestamp --sign <ID> .*Technology Transactions Trainer.app" "$LOG"'
check "signed: both the app and the image are notarised (profile used) and stapled" '[[ $(grep -c "^xcrun notarytool submit .*--keychain-profile <PROFILE>" "$LOG") == 2 && $(grep -c "^xcrun stapler staple" "$LOG") == 2 ]]'
check "signed: the image itself is signed" 'grep -q "^codesign --sign <ID> --timestamp .*\.dmg" "$LOG"'
check "signed: the app is stapled before it is copied into the image" '[[ $(grep -n "^xcrun stapler staple" "$LOG" | head -1 | cut -d: -f1) -lt $(grep -n "^hdiutil create" "$LOG" | head -1 | cut -d: -f1) ]]'
check "signed: neither value is printed" '! grep -Fq "$ID" "$T/out" && ! grep -Fq "$PROF" "$T/out"'
check "signed: neither value is stored in anything the run left (outside the stubs, which redact)" '! grep -rlF -e "$ID" -e "$PROF" "$T/tech" "$T/out" "$LOG" 2>/dev/null | grep .'

# 4. check-app runs on the .app before any signing, and a failing check stops the build.
check "order: release-app, then check-app on the .app, then the first signing call" '[[ $(grep -n "^release-app" "$LOG" | head -1 | cut -d: -f1) -lt $(grep -n "^check-app Technology Transactions Trainer.app" "$LOG" | head -1 | cut -d: -f1) && $(grep -n "^check-app" "$LOG" | head -1 | cut -d: -f1) -lt $(grep -n "^codesign" "$LOG" | head -1 | cut -d: -f1) ]]'
new_tree selftest; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF" FAKE_CHECK_FAIL=1
check "a failed bundle check: non-zero, nothing signed, notarised or imaged" '[[ $RC != 0 ]] && ! grep -Eq "^(codesign|xcrun|hdiutil|ditto)" "$LOG" && nodmg'
new_tree selftest-unsigned; run FAKE_CHECK_FAIL=1
check "a failed bundle check on an unsigned build also makes no image" '[[ $RC != 0 ]] && nodmg'

# 5. A rejected notarisation is never reported as notarised.
new_tree rejected; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF" FAKE_NOTARY_FAIL=1
check "a rejected notarisation: non-zero, no NOTARISED claim, no image" '[[ $RC != 0 ]] && ! grep -q "NOTARISED" "$T/out" && nodmg'

# 6. The timestamp service: retried, only for its own phrase, and a rerun is safe.
export TTT_SIGN_RETRY_WAITS="0 0 0"
new_tree ts2; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF" FAKE_TS_FAILS=2
check "timestamp unavailable twice, then fine: the build completes, signed" '[[ $RC == 0 ]] && grep -q "^SIGNED and NOTARISED" "$T/out"'
check "timestamp unavailable twice: three signing tries of the app, each wait announced, and the image is signed too" '[[ $(grep -c "^codesign --force --options runtime" "$LOG") == 3 ]] && grep -Fq "Apple'"'"'s timestamp service is not available (try 1 of 4); waiting 0 s." "$T/out" && grep -Fq "(try 2 of 4)" "$T/out" && ! grep -Fq "(try 3 of 4)" "$T/out" && grep -q "^codesign --sign <ID> --timestamp .*\.dmg" "$LOG"'
new_tree ts4; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF" FAKE_TS_FAILS=9
check "timestamp unavailable on all 4 tries: stops, naming the timestamp service and that a rerun is safe" '[[ $RC != 0 ]] && [[ $(grep -c "^codesign --force --options runtime" "$LOG") == 4 ]] && grep -Fq "(try 3 of 4)" "$T/out" && grep -q "timestamp service was not available" "$T/out" && grep -q "Rerunning this script is safe" "$T/out"'
check "timestamp unavailable on all 4 tries: nothing notarised or imaged, identity not printed" '! grep -Eq "^(xcrun notarytool|hdiutil)" "$LOG" && nodmg && ! grep -Fq "$ID" "$T/out"'
new_tree other; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF" FAKE_OTHER_ERR=1
check "another codesign error: stops at once, one try, no wait announced, identity masked" '[[ $RC != 0 ]] && [[ $(grep -c "^codesign --force" "$LOG") == 1 ]] && ! grep -q "timestamp service" "$T/out" && grep -q "cannot be used" "$T/out" && ! grep -Fq "$ID" "$T/out"'
new_tree rerun; run SIGNING_IDENTITY="$ID" NOTARY_PROFILE="$PROF" FAKE_APP_SIGNED=1
check "rerun on an app already signed and stapled: not signed or notarised again, the image is made and signed" '[[ $RC == 0 ]] && ! grep -q "^codesign --force" "$LOG" && ! grep -q "^ditto" "$LOG" && [[ $(grep -c "^xcrun notarytool submit" "$LOG") == 1 ]] && grep -q "^codesign --sign <ID> --timestamp .*\.dmg" "$LOG" && grep -q "already signed and stapled" "$T/out" && grep -q "^SIGNED and NOTARISED" "$T/out"'
unset TTT_SIGN_RETRY_WAITS

echo "build-desktop.test.sh: $pass passed, $fail failed"
[[ $fail == 0 ]]
