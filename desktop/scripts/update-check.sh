#!/usr/bin/env bash
# data written by build N opens in build N+1 (M4 Task 3; the plan's Review Focus 5, an app update).
#
# The WebView keeps the app's data (IndexedDB: settings, sessions, habits) in a folder named by the app's identifier, so an update
# keeps it only if the identifier stays the same. This builds two self-test .apps (selftest-build.sh) with one throwaway identifier,
# the same for both, and versions N and N+1: nothing else differs. Build N is launched and drives first run and one scripted session
# (the scripted provider makes no call), then quits. Build N+1 is launched and only reads: it must open on Home with the same
# sessions N stored. If the identifier changed between the builds, N+1 would open on Welcome with nothing stored, and this fails.
#
# Usage: update-check.sh
# The data folders the run's identifier left are removed at the end, each path printed. Nothing else is removed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=selftest-lib.sh
. "$here/selftest-lib.sh"

run_id="$(date +%s)-$$"
work="${TMPDIR:-/tmp}/ttt-update-check-$run_id"
mkdir -p "$work/n" "$work/n1"
version_n=$(selftest_package_version)
version_n1=$(node -p "const [a,b,c]=process.argv[1].split('.').map(Number); [a,b,c+1].join('.')" "$version_n")
# One identifier for both builds: an update keeps the app's identifier.
suffix_n="u$run_id"
suffix_n1="u$run_id"

echo "building N ($version_n) and N+1 ($version_n1) in $work ..."
app_n=$("$here/selftest-build.sh" "$suffix_n" "$version_n" "$work/n" | tail -1)
app_n1=$("$here/selftest-build.sh" "$suffix_n1" "$version_n1" "$work/n1" | tail -1)
id_n=$(selftest_identifier "$app_n")
id_n1=$(selftest_identifier "$app_n1")
trap 'selftest_clean "$id_n"; [ "$id_n1" = "$id_n" ] || selftest_clean "$id_n1"' EXIT
echo "N:   $id_n $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app_n/Contents/Info.plist")"
echo "N+1: $id_n1 $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app_n1/Contents/Info.plist")"

# Launches one build in a mode and prints what it said (its `result` JSON), failing if it did not finish.
launch() {
  local bundle=$1 mode=$2 log=$3 bin code
  bin=$(selftest_binary "$bundle")
  set +e
  TTT_MAC_SELFTEST=$mode "$bin" >"$log" 2>"$log.err" &
  local pid=$! waited=0
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1
    waited=$((waited + 1))
    if [ $waited -gt 300 ]; then kill "$pid" 2>/dev/null; echo "FAIL: $bundle ($mode) did not finish within 300s" >&2; return 1; fi
  done
  wait "$pid"
  code=$?
  set -e
  local said
  said=$(sed -n 's/^ttt-selftest: //p' "$log")
  case "$said" in
    result*) [ "$code" -eq 0 ] || { echo "FAIL: $mode exited $code" >&2; return 1; } ;;
    *) echo "FAIL: $mode did not finish: $said (exit $code)" >&2; return 1 ;;
  esac
  echo "${said#result }"
}
field() { node -e 'const r=JSON.parse(process.argv[1]); const v=r[process.argv[2]]; console.log(typeof v==="string"?v:JSON.stringify(v))' "$1" "$2"; }

said_n=$(launch "$app_n" drive "$work/n.out")
echo "N wrote:  $said_n"
said_n1=$(launch "$app_n1" count "$work/n1.out")
echo "N+1 read: $said_n1"

fail=0
sessions_n=$(field "$said_n" sessions)
sessions_n1=$(field "$said_n1" sessions)
[ "$sessions_n" != "[]" ] || { echo "FAIL: build N stored no session" >&2; fail=1; }
[ "$sessions_n1" = "$sessions_n" ] || { echo "FAIL: build N+1 holds sessions $sessions_n1, not N's $sessions_n" >&2; fail=1; }
[ "$(field "$said_n1" home)" = true ] || { echo "FAIL: build N+1 did not open on Home (first run was asked again)" >&2; fail=1; }
[ "$(field "$said_n1" habits)" = "$(field "$said_n" habits)" ] || { echo "FAIL: build N+1's habits are not N's" >&2; fail=1; }
[ "$(field "$said_n1" provider)" = "$(field "$said_n" provider)" ] || { echo "FAIL: build N+1's provider is not N's" >&2; fail=1; }
[ $fail -eq 0 ] || exit 1
echo "update-check passed: data written by build N ($version_n) opens in build N+1 ($version_n1): $sessions_n1 on Home"
