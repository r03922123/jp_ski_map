#!/usr/bin/env bash
# Build the place index into a Meilisearch dump and deploy it to Cloud Run (SPEC-place-search v1.13).
# Run from the repo root after the place data changes:  infra/meilisearch/deploy.sh
# Needs docker and gcloud (project jp-ski-map). Prints the service URL; the search key it uses is
# derived from the master key and a fixed key uid, so it stays the same across rebuilds.
# Cost: Cloud Run scales to zero with at most one instance, which keeps it in the free tier.
set -euo pipefail

PROJECT=jp-ski-map
REGION=asia-northeast1  # Tokyo, next to Vercel's hnd1
SERVICE=hakuba-meili
REPO="$REGION-docker.pkg.dev/$PROJECT/hakuba"
SEARCH_KEY_UID=5f0c8f5e-2b1a-4c1e-9b7a-8a8e4b2d6c11  # fixed: same uid + same master key = same key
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
docker run -d --name "$name" -p 127.0.0.1:7711:7700 -e MEILI_MASTER_KEY="$MASTER" \
  -e MEILI_NO_ANALYTICS=true getmeili/meilisearch:v1.57.0 >/dev/null
for _ in $(seq 50); do curl -sf http://127.0.0.1:7711/health >/dev/null && break; sleep 0.2; done
HAKUBA_MEILI_URL=http://127.0.0.1:7711 HAKUBA_MEILI_KEY="$MASTER" \
  uvx --from 'uv==0.9.30' uv run --directory "$ROOT/services/api" --frozen \
  python -m hakuba_api.places.cascade
auth=(-H "Authorization: Bearer $MASTER" -H "Content-Type: application/json")
curl -sf "${auth[@]}" -X POST http://127.0.0.1:7711/keys -d "{\"uid\":\"$SEARCH_KEY_UID\",
  \"name\":\"hakuba-api search\",\"actions\":[\"search\"],\"indexes\":[\"places\"],
  \"expiresAt\":null}" >/dev/null || true  # already there on a rerun of the same container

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
# Cloud Build, not local docker: a local classic build on this Mac writes mixed layer formats
# that Cloud Run refuses ("Container import failed").
gcloud builds submit "$work" --project "$PROJECT" \
  --tag "$REPO/meilisearch:$IMAGE_TAG" --quiet >/dev/null
sa="$(gcloud projects describe "$PROJECT" --format 'value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud secrets add-iam-policy-binding meili-master-key --project "$PROJECT" \
  --member "serviceAccount:$sa" --role roles/secretmanager.secretAccessor >/dev/null
gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --image "$REPO/meilisearch:$IMAGE_TAG" --port 8080 --allow-unauthenticated \
  --min-instances 0 --max-instances 1 --cpu 1 --memory 512Mi --cpu-boost \
  --execution-environment gen2 --set-secrets MEILI_MASTER_KEY=meili-master-key:latest \
  --quiet >/dev/null
gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --format 'value(status.url)'
