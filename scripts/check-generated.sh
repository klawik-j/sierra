#!/usr/bin/env bash
# Fails when a generated file no longer matches what it is generated from:
#   apps/api/drizzle      migrations, from apps/api/src/db/schema.ts           npm run db:generate
#   docs/asset-icons.svg  icon sheet, from apps/web/src/features/assets/assetIcons.ts  npx tsx scripts/icon-sheet.ts
# It runs both generators and compares before and after, so on failure the fresh files are there to commit.
set -euo pipefail
cd "$(dirname "$0")/.."

snapshot() { find apps/api/drizzle docs/asset-icons.svg -type f -exec sha256sum {} + | sort -k 2; }

before=$(snapshot)
# No terminal: if drizzle-kit has a question (for example whether a column was renamed), it must not wait for an answer.
timeout 120 npm run db:generate </dev/null >/dev/null
npx tsx scripts/icon-sheet.ts >/dev/null
after=$(snapshot)

if [ "$before" != "$after" ]; then
  echo "Generated files were out of date. Changed by regenerating:" >&2
  diff <(echo "$before") <(echo "$after") | grep '^[<>]' | awk '{print "  " $3}' | sort -u >&2
  echo "Commit them (a schema change needs its migration; an icon change needs the new sheet)." >&2
  exit 1
fi
echo "Migrations and the icon sheet are up to date."
