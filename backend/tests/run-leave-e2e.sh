#!/usr/bin/env bash
# Live HTTP check of leave rebalancing in a throwaway backend copy: no real .env, data files or Supabase.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(mktemp -d -t questo-leave-e2e-XXXXXX)"
trap 'rm -rf "$sandbox"' EXIT
cp -R "$here/src" "$here/tests" "$here/package.json" "$here/tsconfig.json" "$sandbox/"
ln -s "$here/node_modules" "$sandbox/node_modules"
: > "$sandbox/.env"
cd "$sandbox"
env -i PATH="$PATH" HOME="$HOME" ${E2E_VERBOSE:+E2E_VERBOSE=1} bun tests/leaveRebalance.e2e.ts
