#!/usr/bin/env bash
# Browser check of the standup agent panel. Sandboxed backend copy; frontend Supabase disabled; Slack mocked.
# Requires playwright-core (PW_CORE) and Chrome (CHROME); defaults below match a macOS dev machine.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(mktemp -d -t questo-standup-ui-XXXXXX)"
trap 'rm -rf "$sandbox"' EXIT
cp -R "$here/src" "$here/tests" "$here/package.json" "$here/tsconfig.json" "$sandbox/"
ln -s "$here/node_modules" "$sandbox/node_modules"
: > "$sandbox/.env"
cd "$sandbox"
env -i PATH="$PATH" HOME="$HOME" ${E2E_VERBOSE:+E2E_VERBOSE=1} \
  PW_CORE="${PW_CORE:-/tmp/pwq/node_modules/playwright-core/index.mjs}" \
  CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" \
  FRONTEND_DIR="$here/../frontend" SHOT="${SHOT:-/tmp/standup-agent-panel.png}" \
  bun tests/standupAgent.ui.ts
