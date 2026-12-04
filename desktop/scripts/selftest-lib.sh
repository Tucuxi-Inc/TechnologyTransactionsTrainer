# Shared by privacy-check.sh and update-check.sh (sourced, not run). Test builds only.

# The folders macOS and the WebView keep for one app, by its identifier. Only these places are looked in, one level deep, and only
# a name that is the identifier itself, or the identifier followed by "." (a .plist, a .savedState), is returned: a self-test
# identifier is unique to its run, and the right edge keeps run ...-2624 from matching run ...-26240.
selftest_data_dirs() {
  local identifier=$1 place suffix
  case "$identifier" in
    com.tucuxi.technologytransactionstrainer.selftest-?*) ;;
    *) echo "refusing to look for the data of $identifier: not a self-test identifier" >&2; return 1 ;;
  esac
  suffix=${identifier#com.tucuxi.technologytransactionstrainer.selftest-}
  case "$suffix" in
    *[!a-z0-9-]*) echo "refusing to look for the data of $identifier: its suffix is not lower-case letters, digits and '-'" >&2; return 1 ;;
  esac
  for place in "$HOME/Library/WebKit" "$HOME/Library/Caches" "$HOME/Library/HTTPStorages" "$HOME/Library/Application Support" \
    "$HOME/Library/Saved Application State" "$HOME/Library/Preferences" "$HOME/Library/Containers" "$HOME/Library/Cookies"; do
    [ -d "$place" ] || continue
    # A folder find may not read (Containers, say) is not an error here: nothing of ours is in it.
    find "$place" -maxdepth 1 \( -name "$identifier" -o -name "$identifier.*" \) 2>/dev/null || true
  done
}

# Removes the data folders of a self-test identifier, printing each path first.
selftest_clean() {
  local identifier=$1 p
  selftest_data_dirs "$identifier" | while IFS= read -r p; do
    [ -n "$p" ] || continue
    echo "removing self-test data: $p"
    rm -rf -- "$p"
  done
}

# The identifier of a built .app.
selftest_identifier() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist"
}

# The binary of a built .app.
selftest_binary() {
  echo "$1/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$1/Contents/Info.plist")"
}

# The version the app's package.json holds.
selftest_package_version() {
  node -p "require('$(cd "$(dirname "${BASH_SOURCE[0]}")/../../app" && pwd)/package.json').version"
}
