#!/usr/bin/env bash
# Build the place index into a Meilisearch dump and deploy it to Cloud Run (SPEC-place-search v1.13).
# Run from the repo root after the place data changes:  infra/meilisearch/deploy.sh
# Needs docker and gcloud (project jp-ski-map). Prints the service URL. The API's search-only key
# is derived from the master key and a fixed key uid, so it stays the same across rebuilds.
# Cost: Cloud Run scales to zero with at most one instance, and Artifact Registry keeps the
# last 3 images, which keeps it in the free tier.
#
# First deploy only, put the URL and the search key in Vercel without printing the key:
#   printf %s "$URL" | vercel env add HAKUBA_MEILI_URL production
#   M=$(gcloud secrets versions access latest --secret meili-master-key --project jp-ski-map)
#   curl -s -H "Authorization: Bearer $M" "$URL/keys/$SEARCH_KEY_UID" |
#     python3 -c 'import json,sys;sys.stdout.write(json.load(sys.stdin)["key"])' |
#     vercel env add HAKUBA_MEILI_KEY production --sensitive
set -euo pipefail

PROJECT=jp-ski-map
REGION=asia-northeast1  # Tokyo, next to Vercel's hnd1
SERVICE=hakuba-meili
REPO="$REGION-docker.pkg.dev/$PROJECT/hakuba"
SEARCH_KEY_UID=5f0c8f5e-2b1a-4c1e-9b7a-8a8e4b2d6c11  # fixed: same uid + same master key = same key
RUN_SA=hakuba-meili@$PROJECT.iam.gserviceaccount.com  # runs the service; may read only the key
IMAGE_TAG=$(git rev-parse --short HEAD)
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)

if ! gcloud secrets describe meili-master-key --project "$PROJECT" >/dev/null 2>&1; then
  openssl rand -base64 32 | tr -d '\n' |
    gcloud secrets create meili-master-key --project "$PROJECT" --data-file=- >/dev/null
fi
MASTER=$(gcloud secrets versions access latest --secret meili-master-key --project "$PROJECT")

# 1. Index the places in a throwaway local Meilisearch of the same version.
name="meili-build-$$"
work=$(mktemp -d)
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
# the key goes through files, not arguments, so `ps` and `docker inspect` don't show it
printf 'MEILI_MASTER_KEY=%s\nMEILI_NO_ANALYTICS=true\n' "$MASTER" >"$work/env"
printf 'Authorization: Bearer %s\nContent-Type: application/json\n' "$MASTER" >"$work/headers"
docker run -d --name "$name" -p 127.0.0.1:7711:7700 --env-file "$work/env" \
  getmeili/meilisearch:v1.57.0 >/dev/null
for _ in $(seq 50); do curl -sf http://127.0.0.1:7711/health >/dev/null && break; sleep 0.2; done
HAKUBA_MEILI_URL=http://127.0.0.1:7711 HAKUBA_MEILI_KEY="$MASTER" \
  uvx --from 'uv==0.9.30' uv run --directory "$ROOT/services/api" --frozen \
  python -m hakuba_api.places.cascade
auth=(-H "@$work/headers")
curl -sf "${auth[@]}" -X POST http://127.0.0.1:7711/keys -d "{\"uid\":\"$SEARCH_KEY_UID\",
  \"name\":\"hakuba-api search\",\"actions\":[\"search\"],\"indexes\":[\"places\"],
  \"expiresAt\":null}" >/dev/null
# without this key every production search gets a 403 and silently falls back: stop here instead
curl -sf "${auth[@]}" "http://127.0.0.1:7711/keys/$SEARCH_KEY_UID" >/dev/null ||
  { echo "search key missing from the index" >&2; exit 1; }

# 2. Dump it (keys included) and copy the file out.
task=$(curl -sf "${auth[@]}" -X POST http://127.0.0.1:7711/dumps | python3 -c 'import json,sys;print(json.load(sys.stdin)["taskUid"])')
for _ in $(seq 300); do
  status=$(curl -sf "${auth[@]}" "http://127.0.0.1:7711/tasks/$task" | python3 -c 'import json,sys;t=json.load(sys.stdin);print(t["status"], (t.get("details") or {}).get("dumpUid") or "")')
  [[ $status == succeeded* || $status == failed* ]] && break
  sleep 0.2
done
[[ $status == succeeded* ]] || { echo "dump failed: $status" >&2; exit 1; }
docker cp "$name:/meili_data/dumps/${status#succeeded }.dump" "$work/places.dump"
cp "$HERE/Dockerfile" "$work/"

# 3. Build the image, deploy.
gcloud artifacts repositories describe hakuba --location "$REGION" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud artifacts repositories create hakuba --repository-format docker --location "$REGION" \
    --project "$PROJECT" >/dev/null
printf '[{"name":"keep-3","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":3}},
{"name":"delete-rest","action":{"type":"Delete"},"condition":{"tagState":"any"}}]' >"$work/cleanup.json"
gcloud artifacts repositories set-cleanup-policies hakuba --location "$REGION" --project "$PROJECT" \
  --policy "$work/cleanup.json" --no-dry-run --quiet >/dev/null
# Cloud Build, not local docker: a local classic build on this Mac writes mixed layer formats
# that Cloud Run refuses ("Container import failed").
gcloud builds submit "$work" --project "$PROJECT" \
  --tag "$REPO/meilisearch:$IMAGE_TAG" --quiet >/dev/null
# a service account of its own with no project role: it can read the master key and nothing else
gcloud iam service-accounts describe "$RUN_SA" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud iam service-accounts create hakuba-meili --project "$PROJECT" \
    --display-name "Meilisearch on Cloud Run" >/dev/null
gcloud secrets add-iam-policy-binding meili-master-key --project "$PROJECT" \
  --member "serviceAccount:$RUN_SA" --role roles/secretmanager.secretAccessor >/dev/null
gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --image "$REPO/meilisearch:$IMAGE_TAG" --port 8080 --allow-unauthenticated \
  --min-instances 0 --max-instances 1 --cpu 1 --memory 512Mi --cpu-boost \
  --execution-environment gen2 --service-account "$RUN_SA" --set-secrets MEILI_MASTER_KEY=meili-master-key:latest \
  --quiet >/dev/null
gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --format 'value(status.url)'
