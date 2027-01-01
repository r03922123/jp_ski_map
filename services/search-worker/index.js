// BGE-M3 place search for services/api (HAKUBA_SEMANTIC_URL): Workers AI embeds the query, and the
// places' vectors, built by ml/search `export_vectors`, ship with the Worker.
import ids from "./vectors/ids.json";
import buffer from "./vectors/vectors.bin";
import { cacheKey, createQueryCache } from "./cache.js";
import { search } from "./search.js";

const rows = new Int8Array(buffer);
const queryCache = createQueryCache(256);
// SEARCH_KEY sits in the request path, so shared caches must not store responses publicly.
const SEARCH_HEADERS = { "Cache-Control": "private, max-age=300" };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // The key is the first path part, so the API needs only a base URL. No key set means closed.
    const [, key, action] = url.pathname.split("/");
    if (!env.SEARCH_KEY || key !== env.SEARCH_KEY) return new Response("Not found", { status: 404 });
    if (action === "health") return Response.json({ status: "ok", entries: ids.length });
    if (action !== "search") return new Response("Not found", { status: 404 });

    const q = (url.searchParams.get("q") ?? "").trim();
    const k = Number(url.searchParams.get("k") ?? 8);
    if (!q || q.length > 200 || !Number.isInteger(k) || k < 1 || k > 20)
      return new Response("Bad request", { status: 400 });

    const keyForQuery = cacheKey(q, k, env.MIN_SCORE);
    const cached = queryCache.get(keyForQuery);
    if (cached !== undefined) {
      return Response.json(cached, { headers: SEARCH_HEADERS });
    }

    const { data } = await env.AI.run("@cf/baai/bge-m3", { text: [q] });
    const hits = search(data[0], ids, rows, k, Number(env.MIN_SCORE));
    queryCache.set(keyForQuery, hits);
    return Response.json(hits, { headers: SEARCH_HEADERS });
  },
};
