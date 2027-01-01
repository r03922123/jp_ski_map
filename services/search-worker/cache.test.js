import assert from "node:assert/strict";
import test from "node:test";
import { cacheKey, createQueryCache } from "./cache.js";

test("cache hits, misses, and refreshes LRU recency", () => {
  const cache = createQueryCache(2);
  assert.equal(cache.get("a"), undefined);
  cache.set("a", [1]);
  cache.set("b", [2]);
  // Touch "a" so "b" becomes the least recently used entry.
  assert.deepEqual(cache.get("a"), [1]);
  cache.set("c", [3]);
  assert.equal(cache.size, 2);
  assert.equal(cache.get("b"), undefined);
  assert.deepEqual(cache.get("a"), [1]);
  assert.deepEqual(cache.get("c"), [3]);
});

test("updating an existing key at capacity does not evict another entry", () => {
  const cache = createQueryCache(2);
  cache.set("a", [1]);
  cache.set("b", [2]);
  cache.set("a", [10]);
  assert.equal(cache.size, 2);
  assert.deepEqual(cache.get("a"), [10]);
  assert.deepEqual(cache.get("b"), [2]);
});

test("cacheKey preserves query case and distinguishes parameters", () => {
  assert.notEqual(cacheKey("Hakuba", 8, 0.46), cacheKey("hakuba", 8, 0.46));
  assert.notEqual(cacheKey("Hakuba", 8, 0.46), cacheKey("Hakuba", 5, 0.46));
  assert.notEqual(cacheKey("Hakuba", 8, 0.46), cacheKey("Hakuba", 8, 0.5));
  assert.equal(cacheKey("Hakuba", 8, 0.46), cacheKey("Hakuba", 8, 0.46));
});
