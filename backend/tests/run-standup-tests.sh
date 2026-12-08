#!/usr/bin/env bash
# Runs the standup agent tests in a throwaway copy of the backend, so the real .questo-*.json files,
# .env secrets and Supabase are never read or written.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(mktemp -d -t questo-standup-XXXXXX)"
trap 'rm -rf "$sandbox"' EXIT
cp -R "$here/src" "$here/tests" "$here/package.json" "$here/tsconfig.json" "$sandbox/"
ln -s "$here/node_modules" "$sandbox/node_modules"
: > "$sandbox/.env"
cd "$sandbox"
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test QUESTO_WATCHDOG=off QUESTO_STANDUP_AGENT=off \
  bun test tests/standupAgent.test.ts "$@"
