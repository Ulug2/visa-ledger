#!/usr/bin/env bash
# Runs the challenge judges' conformance check on both live sites and keeps the reports.
#
#   scripts/run-conformance.sh
#
# It always uses the check on the challenge repository's current main branch, exported from
# the agentic-web clone next to this repository (or AGENTIC_WEB=<path>). The clone's own
# files and branch are not touched.
#
# Each run saves docs/conformance/<UTC time>/: sponsor-ledger.txt, open-roles.txt and
# summary.txt. The folder is in .gitignore.
#
# The check's one real model request needs an Otari key, read only from the
# CONFORMANCE_OTARI_API_KEY environment variable. Without it that request is skipped. The key
# is never passed as an argument, and is blanked out if it ever appears in the output.
#
# Exits 0 when both sites pass, 1 when one fails, 2 when the check could not start.
set -uo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
clone="${AGENTIC_WEB:-$root/../agentic-web}"
if ! git -C "$clone" rev-parse --git-dir >/dev/null 2>&1; then
  echo "No agentic-web clone at $clone. Clone https://github.com/cognizant-ai-labs/agentic-web there, or set AGENTIC_WEB." >&2
  exit 2
fi

tool="$(mktemp -d)"
trap 'rm -rf "$tool"' EXIT
if ! git -C "$clone" fetch --quiet https://github.com/cognizant-ai-labs/agentic-web.git main; then
  echo "Could not download the challenge repository's main branch. Check your connection." >&2
  exit 2
fi
commit="$(git -C "$clone" rev-parse FETCH_HEAD)"
if ! git -C "$clone" archive "$commit" conformance skills | tar -x -C "$tool"; then
  echo "Could not export the conformance check." >&2
  exit 2
fi

stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
out="$root/docs/conformance/$stamp"
mkdir -p "$out" || exit 2
if [ -n "${CONFORMANCE_OTARI_API_KEY:-}" ]; then key="set"; else key="not set, so the real model request is skipped"; fi
{
  echo "Run: $stamp"
  echo "Check: cognizant-ai-labs/agentic-web@$commit"
  echo "Otari key: $key"
} | tee "$out/summary.txt"

# Copies input to output with the key blanked out, before anything is saved.
redact='const key = process.env.CONFORMANCE_OTARI_API_KEY;
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("line", (line) => console.log(key ? line.split(key).join("[key]") : line));'

failed=0
check() {
  echo
  echo "== $1: $2"
  node "$tool/conformance/check_site.mjs" "$2" 2>&1 | node -e "$redact" | tee "$out/$1.txt"
  local code="${PIPESTATUS[0]}"
  [ "$code" -eq 0 ] || failed=1
  local result
  result="$(grep '^Result:' "$out/$1.txt" | tail -1)"
  echo "$1: ${result:-No result, exit code $code. See $1.txt.}" >> "$out/summary.txt"
}
check sponsor-ledger https://sponsor-ledger.vercel.app/
check open-roles https://open-roles-board.vercel.app/

echo
cat "$out/summary.txt"
echo "Saved in ${out#"$root"/}/"
exit "$failed"
