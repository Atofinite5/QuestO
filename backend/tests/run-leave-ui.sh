#!/usr/bin/env bash
# Browser check of the leave handover dialog. Sandboxed backend copy; frontend Supabase disabled; fake SMTP.
# Requires playwright-core (PW_CORE) and Chrome (CHROME); defaults match a macOS dev machine.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(mktemp -d -t questo-leave-ui-XXXXXX)"
trap 'rm -rf "$sandbox"' EXIT
cp -R "$here/src" "$here/tests" "$here/package.json" "$here/tsconfig.json" "$sandbox/"
ln -s "$here/node_modules" "$sandbox/node_modules"
: > "$sandbox/.env"
cd "$sandbox"
env -i PATH="$PATH" HOME="$HOME" ${E2E_VERBOSE:+E2E_VERBOSE=1} \
  PW_CORE="${PW_CORE:-/tmp/pwq/node_modules/playwright-core/index.mjs}" \
  CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" \
  FRONTEND_DIR="$here/../frontend" \
  bun tests/leaveRebalance.ui.ts
