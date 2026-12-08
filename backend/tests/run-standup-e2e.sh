#!/usr/bin/env bash
# Live end-to-end check in a throwaway backend copy: no real .env, data files or Supabase are used.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(mktemp -d -t questo-standup-e2e-XXXXXX)"
trap 'rm -rf "$sandbox"' EXIT
cp -R "$here/src" "$here/tests" "$here/package.json" "$here/tsconfig.json" "$sandbox/"
ln -s "$here/node_modules" "$sandbox/node_modules"
: > "$sandbox/.env"
cd "$sandbox"
env -i PATH="$PATH" HOME="$HOME" ${E2E_VERBOSE:+E2E_VERBOSE=1} bun tests/standupAgent.e2e.ts
