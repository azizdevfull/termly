#!/usr/bin/env bash
# Runs the Tauri CLI, then checks the app's signature. The release workflow
# uses it as `tauriScript`, so a badly signed app fails before any upload: the
# release may already be public for Windows by then. Runs in app/.
set -euo pipefail

npm run tauri -- "$@"

app="$(find ../target -maxdepth 6 -path '*/bundle/macos/Termly.app' | head -n1)"
[ -n "$app" ] || { echo "Termly.app was not built" >&2; exit 1; }
codesign --verify --deep --strict --verbose=2 "$app"
codesign -d -r- "$app" 2>&1 | tee /dev/stderr | grep 'certificate leaf' >/dev/null
