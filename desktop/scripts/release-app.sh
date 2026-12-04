#!/usr/bin/env bash
# Builds the release .app (`tauri build --bundles app`, whose beforeBuildCommand is the app's `npm run build:desktop`, bundle check
# included) and runs check-app.sh on it in release mode: no self-test code, the release identifier. `npm run check:release-app`.
# Prints the checked .app's path as its last line.
set -euo pipefail
desktop="$(cd "$(dirname "$0")/.." && pwd)"
bundle="$desktop/src-tauri/target/release/bundle/macos/Technology Transactions Trainer.app"
(cd "$desktop" && npx tauri build --bundles app)
"$desktop/scripts/check-app.sh" "$bundle"
echo "$bundle"
