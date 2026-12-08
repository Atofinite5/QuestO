#!/usr/bin/env bash
# Runs the meeting-notes tests in a throwaway copy of the backend: the real .questo-*.json files, .env secrets
# and Supabase are never read or written.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
sandbox="$(mktemp -d -t questo-meeting-XXXXXX)"
trap 'rm -rf "$sandbox"' EXIT
cp -R "$here/src" "$here/tests" "$here/package.json" "$here/tsconfig.json" "$sandbox/"
ln -s "$here/node_modules" "$sandbox/node_modules"
: > "$sandbox/.env"
cd "$sandbox"
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test QUESTO_WATCHDOG=off QUESTO_STANDUP_AGENT=off QUESTO_LEAVE_REBALANCE=off QUESTO_ROADMAP_REVIEW=off \
  QUESTO_MEETING_NOTES_STORE="$sandbox/meeting-notes.json" \
  SMTP_HOST=127.0.0.1 SMTP_PORT=4731 SMTP_SECURE=false SMTP_FROM=team@questo.test \
  bun test ${MEETING_TEST_FILES:-tests/meetingExtractor.test.ts} "$@"
