# Meilisearch for the place-search cascade (SPEC-place-search v1.13), on Cloud Run.
# The index is baked in as an official Meilisearch dump and imported at start, so the
# container is stateless: a new revision is a new index. Built by deploy.sh.
FROM getmeili/meilisearch:v1.57.0
COPY places.dump /dumps/places.dump
ENV MEILI_ENV=production \
    MEILI_NO_ANALYTICS=true \
    MEILI_HTTP_ADDR=0.0.0.0:8080 \
    MEILI_IMPORT_DUMP=/dumps/places.dump
