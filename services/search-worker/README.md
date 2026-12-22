# search-worker: BGE-M3 place search

A Cloudflare Worker the API calls through `HAKUBA_SEMANTIC_URL`. Design and results:
[SPEC-place-search v1.12](../../docs/specs/SPEC-place-search.md).

```bash
node --test                                                   # here
(cd ../../ml/search && uv run python -m hakuba_search.export_vectors)   # after the place index changes
npx wrangler deploy                                           # needs `npx wrangler login`
```

- **Key:** the Worker answers only under `/<SEARCH_KEY>/` (a Wrangler secret). The full base URL is in Vercel's
  `HAKUBA_SEMANTIC_URL` and the owner's `~/.config/jp_ski_map/search-worker-url.txt`. Never commit or print it.
- **Turn it off:** remove `HAKUBA_SEMANTIC_URL` from Vercel's production environment and deploy again. Search
  falls back to lexical.
- **Cost:** Workers AI's free plan allows 10,000 neurons a day, about 9 million tokens of BGE-M3. Past it, calls fail and
  search is lexical until the next day.
