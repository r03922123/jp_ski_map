#!/usr/bin/env bash
# Deploy the committed code to Vercel (SPEC-deploy Phase B item 8, Phase C). CI runs it on main.
#
#   scripts/deploy-vercel.sh            preview
#   scripts/deploy-vercel.sh --prod     production: say so in the report
#   scripts/deploy-vercel.sh --staged   production build the domain doesn't point at yet; prints its
#                                       URL last (CI, SPEC-deploy Phase C; then scripts/promote-vercel.sh)
#
# Uploads a temp folder built from `git archive HEAD`, so uncommitted files (.env, .ux-evidence,
# .run) can't leave this machine. Every check runs before the first `vercel` call.
# Run it from the checkout that holds the Vercel link and the built tiles; both are gitignored.
#
# In the upload, under services/api/: runtime data in data/, tiles in tiles/valhalla_tiles.tar.
# HAKUBA_DATA_DIR and VALHALLA_TILES must point there (Changes item 9): the api service root is
# /var/task in the function, verified at Checkpoint S.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)

die() {
  echo "deploy-vercel: $*" >&2
  exit 1
}

if [[ $# -eq 0 ]]; then
  # Stated outright: with no flag, a new project's first deploy went to production at Probe P.
  TARGET=(--environment preview)
elif [[ $# -eq 1 && $1 == --prod ]]; then
  TARGET=(--prod)
elif [[ $# -eq 1 && $1 == --staged ]]; then
  TARGET=(--prod --skip-domain --json)
else
  die "usage: scripts/deploy-vercel.sh [--prod | --staged]"
fi

# This Mac has the CLI only as an npx copy, not on PATH.
# shortcut: takes the first npx copy found; pin a version here if two different ones ever exist.
if ! command -v vercel >/dev/null; then
  npx_vercel=$(ls "$HOME"/.npm/_npx/*/node_modules/.bin/vercel 2>/dev/null | head -1 || true)
  [[ -n $npx_vercel ]] || die "vercel CLI not found on PATH or in ~/.npm/_npx (run 'npx vercel --version' once)"
  PATH="$(dirname "$npx_vercel"):$PATH"
fi

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
git -C "$ROOT" archive HEAD | tar -x -C "$STAGE"

# Bind the upload through these two variables, not a copied link file. With a dead link file the
# CLI goes on to create a project, and auto-confirms that when an agent runs it without a terminal.
# With the variables it stops at "Project not found" (vercel/vercel, util/projects/link.ts).
LINK="$ROOT/.vercel/project.json"
REPO_LINK="$ROOT/.vercel/repo.json"
link_id() { sed -nE "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"([^\"]+)\".*/\1/p" "$LINK"; }
if [[ -n ${VERCEL_ORG_ID:-}${VERCEL_PROJECT_ID:-} ]]; then
  [[ -n ${VERCEL_ORG_ID:-} && -n ${VERCEL_PROJECT_ID:-} ]] ||
    die "project link incomplete: set both VERCEL_ORG_ID and VERCEL_PROJECT_ID"
elif [[ -f $LINK ]]; then
  VERCEL_ORG_ID=$(link_id orgId)
  VERCEL_PROJECT_ID=$(link_id projectId)
  [[ -n $VERCEL_ORG_ID && -n $VERCEL_PROJECT_ID ]] || die "project link missing orgId or projectId: $LINK"
elif [[ -f $REPO_LINK ]]; then
  read -r VERCEL_ORG_ID VERCEL_PROJECT_ID < <(python3 -c '
import json, sys
try:
    data = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
projects = data.get("projects") or []
picked = next((p for p in projects if p.get("directory") in (".", "", None)), None)
if picked is None and len(projects) == 1:
    picked = projects[0]
if isinstance(picked, dict):
    org = picked.get("orgId") or data.get("orgId") or ""
    prj = picked.get("id") or picked.get("projectId") or ""
    if org and prj:
        print(org, prj)
' "$REPO_LINK") || true
  [[ -n ${VERCEL_ORG_ID:-} && -n ${VERCEL_PROJECT_ID:-} ]] ||
    die "project link missing orgId or projectId: $REPO_LINK"
else
  die "project link missing: run 'vercel link' in this checkout first (the owner does this)"
fi
export VERCEL_ORG_ID VERCEL_PROJECT_ID

API="$STAGE/services/api"
mkdir -p "$API/data/bus" "$API/tiles"

# Only what the API reads at runtime; data/bus/raw and stop_evidence.json stay out of the upload.
for item in resorts.json bus_stops.json bus/timetables bus/sources.json \
  bus/service_exceptions.json bus/footpaths.json walk_pace.json lodging_osm.json \
  lodging_overture.json lodging_readings.json lodging_aliases.json ski_lines.json \
  japan_resorts.json japan_ski_lines; do
  [[ -s $STAGE/data/$item ]] || die "runtime data missing or empty in this commit: data/$item"
  cp -R "$STAGE/data/$item" "$API/data/$item"
done
# Road-time estimates are optional; bus/models.py serves them only if they ship (SPEC-bus-schedules v1.4).
if [[ -d $STAGE/data/bus/estimates ]]; then cp -R "$STAGE/data/bus/estimates" "$API/data/bus/estimates"; fi
# Line shapes for the map's bus layer are optional too (SPEC-bus-schedules v1.5).
if [[ -d $STAGE/data/bus/shapes ]]; then cp -R "$STAGE/data/bus/shapes" "$API/data/bus/shapes"; fi
# bus/models.py reads timetables/<season>/*.json, so a folder without those means no buses at all.
[[ -n $(find "$API/data/bus/timetables" -mindepth 2 -maxdepth 2 -name '*.json') ]] ||
  die "no timetables in this commit: data/bus/timetables/<season>/*.json"
rm -rf "$STAGE/data"

# The web app builds /changelog from it, in a folder of its own.
[[ -s $STAGE/CHANGELOG.md ]] || die "missing or empty in this commit: CHANGELOG.md"
cp "$STAGE/CHANGELOG.md" "$STAGE/apps/web/CHANGELOG.md"

# Nothing else guards this: a truncated tar passes the build and segfaults on the first route.
# The copy is what gets hashed, so the bytes checked are the bytes uploaded.
TILES="$ROOT/infra/valhalla/custom_files/hakuba/valhalla_tiles.tar"
HASH_FILE="$STAGE/infra/valhalla/hakuba-tiles.sha256"
[[ -f $TILES ]] || die "tiles missing: $TILES"
[[ -f $HASH_FILE ]] || die "tile hash missing in this commit: infra/valhalla/hakuba-tiles.sha256"
cp "$TILES" "$API/tiles/valhalla_tiles.tar"
expected=$(cut -d' ' -f1 "$HASH_FILE")
actual=$(shasum -a 256 "$API/tiles/valhalla_tiles.tar" | cut -d' ' -f1)
[[ -n $expected && $actual == "$expected" ]] || die "tile hash mismatch: got $actual, want $expected"

# A browser keeps the terrain files for good, so a wrong one can't be taken back.
python3 - "$STAGE" <<'PY' || die "terrain check failed"
import hashlib, json, pathlib, sys
root = pathlib.Path(sys.argv[1])
files = json.loads((root / "pipeline/terrain.fingerprint.json").read_text())["files"]
if not files:
    sys.exit("terrain fingerprint names no files")
for name, want in files.items():
    if hashlib.sha256((root / "apps/web/public/map" / name).read_bytes()).hexdigest() != want:
        sys.exit(f"terrain fingerprint mismatch: {name}")
PY

# Installed, pyvalhalla alone is over Vercel's 225 MB standard size, and then every new instance
# installs packages before it answers. A padding-free copy as plain files keeps the bundle under it.
python3 "$STAGE/scripts/vendor_valhalla.py" "$API" || die "could not vendor a slim pyvalhalla"

# /api/health answers with this, so a deploy can prove which commit production runs (SPEC-api-contract).
mkdir -p "$API/src/hakuba_api"
git -C "$ROOT" rev-parse HEAD >"$API/src/hakuba_api/build_id.txt"

cd "$STAGE"
echo "deploy-vercel: deploying commit $(git -C "$ROOT" rev-parse HEAD) with: ${TARGET[*]}"
echo "deploy-vercel: vercel CLI $(vercel --version 2>/dev/null)"
if [[ ${1:-} != --staged ]]; then
  vercel deploy "${TARGET[@]}"
  exit
fi
# The smoke step reads the URL from the last line. shortcut: takes `url` or `deployment.url` from the
# CLI's JSON; the first CI run checks that shape, and a missing URL stops the job here.
# With --json, a failed build's reason is in this output only.
json=$(vercel deploy "${TARGET[@]}") || die "vercel deploy failed: $json"
url=$(python3 -c 'import json, sys
d = json.load(sys.stdin)
u = d.get("deployment", d)["url"]
print(u if u.startswith("https://") else "https://" + u)' <<<"$json") || die "no deployment URL in: $json"
echo "$url"
