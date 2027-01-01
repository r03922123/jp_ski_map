export function cacheKey(q, k, minScore) {
  // Keep exact case of trimmed query: @cf/baai/bge-m3 embeddings are case-sensitive.
  return `${q}\0${k}\0${minScore}`;
}

export function createQueryCache(limit = 256) {
  const store = new Map();
  return {
    get(key) {
      const hit = store.get(key);
      if (hit === undefined) return undefined;
      store.delete(key);
      store.set(key, hit);
      return hit;
    },
    set(key, value) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= limit) {
        store.delete(store.keys().next().value);
      }
      store.set(key, value);
    },
    get size() {
      return store.size;
    },
  };
}
