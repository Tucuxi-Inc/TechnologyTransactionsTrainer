#!/usr/bin/env bash
# privacy-check: first run and a scripted session open no connection but loopback (M4 Task 3, PRD §13 item 5 on the Mac build).
#
# §13.5 on the Mac is shown by construction (the page's policy and the native client's host list, each with its own tests) plus this
# one launched run. It builds a self-test .app (selftest-build.sh: a throwaway identifier, the scripted provider, which makes no
# call), launches it with TTT_MAC_SELFTEST set, and the app drives first run and one whole scripted session by itself, then quits.
# Meanwhile `lsof -i` is sampled every 250 ms on the app's process and on every WebKit process that started after it (the page's own
# loads go through WebKit's processes, not the app's). Any connection that is not loopback fails the check.
#
# With TTT_PRIVACY_OLLAMA=1, and Ollama listening on this machine, the app first makes one native call to its /api/tags (the app's
# own model list), so a loopback connection is seen and the sampling is shown to see one. Otherwise that step is skipped and said.
# Ollama is never started here, and nothing calls /api/chat or any model.
#
# Cost if wrong: a connection shorter than the sampling gap would not be seen. The construction tests carry the property; this is
# a second check.
#
# Usage: privacy-check.sh [path-to-a-self-test.app]   (with none, one is built)
# The data folders the run's identifier left are removed at the end, each path printed. Nothing else is removed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=selftest-lib.sh
. "$here/selftest-lib.sh"

run_id="$(date +%s)-$$"
work="${TMPDIR:-/tmp}/ttt-privacy-check-$run_id"
mkdir -p "$work"
if [ $# -ge 1 ]; then
  bundle=$1
else
  echo "building a self-test .app in $work ..."
  bundle=$("$here/selftest-build.sh" "p$run_id" "$(selftest_package_version)" "$work" | tail -1)
fi
identifier=$(selftest_identifier "$bundle")
case "$identifier" in
  com.tucuxi.technologytransactionstrainer.selftest-?*) ;;
  *) echo "FAIL: $bundle is $identifier, not a self-test build; the check never runs on the real app's identifier" >&2; exit 1 ;;
esac
"$here/check-app.sh" "$bundle" --expect-selftest
bin=$(selftest_binary "$bundle")
trap 'selftest_clean "$identifier"' EXIT

# The loopback step is asked for, never assumed: Ollama may be busy with a long run that nothing else may share.
if [ "${TTT_PRIVACY_OLLAMA:-}" != 1 ]; then
  mode=drive
  echo "the loopback step (/api/tags) is skipped (set TTT_PRIVACY_OLLAMA=1 to include it), so no loopback connection is expected"
elif lsof -nP -iTCP:11434 -sTCP:LISTEN >/dev/null 2>&1; then
  mode=drive-ollama
  echo "Ollama is listening on 11434: the app will make one native call to /api/tags (no model is called)"
else
  mode=drive
  echo "Ollama is not running here: the loopback step (/api/tags) is skipped, so no loopback connection is expected"
fi

webkit_pids() { pgrep -f 'com\.apple\.WebKit\.' 2>/dev/null | sort || true; }
webkit_before="$work/webkit-before.txt"
webkit_pids >"$webkit_before"

raw="$work/lsof.txt"
: >"$raw"
TTT_MAC_SELFTEST=$mode "$bin" >"$work/stdout.txt" 2>"$work/stderr.txt" &
pid=$!
start=$(date +%s)
samples=0
listings=0
own_max=0
unix_seen=0
listing="$work/listing.txt"
watched="$work/watched.txt"
echo "$pid app" >"$watched"
timeout=300
while kill -0 "$pid" 2>/dev/null; do
  # The app, its children, and every WebKit process that was not running before it started.
  pids="$pid"
  for c in $(pgrep -P "$pid" 2>/dev/null || true); do pids="$pids,$c"; done
  for w in $(webkit_pids | comm -13 "$webkit_before" -); do
    pids="$pids,$w"
    grep -q "^$w " "$watched" || echo "$w $(ps -o comm= -p "$w" 2>/dev/null | sed 's|.*/||')" >>"$watched"
  done
  # Every open file of the watched processes, not only their sockets, so that each listing can be shown to be real: a listing
  # counts only if it holds the app's own process with at least one entry (it always has files and unix sockets open). lsof's exit
  # status is not used: it is 1 whenever one of the listed processes has just ended, with the rest listed. A listing that fails
  # outright holds nothing and is not counted. The internet rows (IPv4, IPv6) are kept as the connections seen.
  lsof -nP -p "$pids" >"$listing" 2>/dev/null || true
  own=$(awk -v p="$pid" 'NR>1 && $2==p {n++} END {print n+0}' "$listing")
  if [ "$own" -gt 0 ]; then
    listings=$((listings + 1))
    [ "$own" -le "$own_max" ] || own_max=$own
    unix_seen=$((unix_seen + $(awk -v p="$pid" 'NR>1 && $2==p && $5=="unix" {n++} END {print n+0}' "$listing")))
  fi
  awk 'NR>1 && ($5=="IPv4" || $5=="IPv6") {print $1, $2, $8, $9, $10}' "$listing" >>"$raw"
  samples=$((samples + 1))
  if [ $(($(date +%s) - start)) -gt $timeout ]; then
    kill "$pid" 2>/dev/null || true
    echo "FAIL: the app did not finish within ${timeout}s" >&2
    cat "$work/stdout.txt" >&2
    exit 1
  fi
  sleep 0.25
done
set +e
wait "$pid"
code=$?
set -e
elapsed=$(($(date +%s) - start))

# Each connection seen once: command, protocol, endpoints.
conns="$work/connections.txt"
awk '{print $1, $3, $4}' "$raw" | sort -u >"$conns"
is_loopback() {
  local name=$1 end host
  for end in ${name//->/ }; do
    host=${end%:*}
    host=${host#[}
    host=${host%]}
    case "$host" in
      127.* | ::1 | localhost) ;;
      *) return 1 ;;
    esac
  done
}
loop=()
other=()
while read -r cmd proto name; do
  [ -n "$cmd" ] || continue
  if is_loopback "$name"; then loop+=("$cmd $proto $name"); else other+=("$cmd $proto $name"); fi
done <"$conns"

echo "privacy-check: $samples samples over ${elapsed}s, mode $mode, watching:"
sed 's/^/  /' "$watched"
echo "listings that saw the app ($pid): $listings of $samples (at most $own_max open entries in one; $unix_seen unix-socket rows in all)"
echo "connections seen: ${#loop[@]} loopback, ${#other[@]} other"
for c in ${loop[@]+"${loop[@]}"}; do echo "  loopback: $c"; done
for c in ${other[@]+"${other[@]}"}; do echo "  OTHER:    $c"; done

result=$(sed -n 's/^ttt-selftest: //p' "$work/stdout.txt")
echo "the app said: $result (exit $code)"
fail=0
[ ${#other[@]} -eq 0 ] || { echo "FAIL: a connection that is not loopback" >&2; fail=1; }
[ "$code" -eq 0 ] || { echo "FAIL: the app exited $code" >&2; fail=1; }
case "$result" in
  result*) ;;
  *) echo "FAIL: the app did not finish its drive" >&2; fail=1 ;;
esac
sessions=$(printf '%s' "${result#result }" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).sessions.length)}catch{console.log(0)}})')
[ "$sessions" -ge 1 ] || { echo "FAIL: no session was stored" >&2; fail=1; }
# Never pass blind: real listings that saw the app, not loop turns. At least 3, and every try but one (the last may race the
# app's exit) must have been one. The whole drive takes a second or a few, so the count is small: that is the sampling gap's cost.
if [ "$listings" -lt 3 ] || [ $((samples - listings)) -gt 1 ]; then
  echo "FAIL: $listings of $samples lsof listings saw the app: the run was not watched" >&2
  fail=1
fi
# The page's loads go through WebKit's processes: they must have been found and watched (the GPU process is optional).
for kind in com.apple.WebKit.Networking com.apple.WebKit.WebContent; do
  grep -q " $kind\$" "$watched" || { echo "FAIL: WebKit processes not found: no $kind was watched" >&2; fail=1; }
done
if [ "$mode" = drive-ollama ]; then
  # The app reached Ollama, so a loopback connection to it must have been seen: the sampling sees what it is looking for.
  if ! printf '%s\n' ${loop[@]+"${loop[@]}"} | grep -q ':11434'; then
    echo "FAIL: the app called Ollama's /api/tags and no loopback connection to 11434 was seen" >&2
    fail=1
  fi
fi
[ $fail -eq 0 ] || exit 1
echo "privacy-check passed: first run and a scripted session ($sessions stored) opened no connection but loopback"
