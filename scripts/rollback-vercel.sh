#!/usr/bin/env bash
# Return production to the deployment it served before (docs/specs/SPEC-deploy.md, "Release gate").
#
#   scripts/rollback-vercel.sh <deployment id> <production domain> <prepared: true|false>
#
# CI runs it when a check fails after a complete deploy: roll back first, then look for the cause.
set -euo pipefail

die() {
  echo "rollback-vercel: $*" >&2
  exit 1
}

[[ $# -eq 3 ]] || die "usage: scripts/rollback-vercel.sh <deployment id> <production domain> <true|false>"
id=$1
domain=$2
[[ $id == dpl_* ]] || die "not a deployment id: $id"
[[ $3 == true ]] || die "$id never completed Prepare, so it may not come back: fix forward"

vercel rollback "$id" --yes

id_of() { vercel inspect "$1" --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["id"])'; }
for try in 1 2 3 4 5 6 7 8 9 10 11 12; do
  if [[ $(id_of "$domain") == "$id" ]]; then
    echo "::error::production was rolled back to $id. Fix main before the next push: it would deploy again"
    exit 0
  fi
  [[ $try -eq 12 ]] || sleep "${PROMOTE_POLL_S:-5}"
done
die "$domain still doesn't serve $id after 12 checks"
