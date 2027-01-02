import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { search } from "./search.js";

const rows = Int8Array.from([127, 0, 64, 64, 0, 127]);

test("ranks by cosine, keeps the cutoff and k", () => {
  const hits = search([2, 0], ["a", "b", "c"], rows, 5, 0.46);
  assert.deepEqual(hits.map((h) => h.id), ["a", "b"]);
  assert.ok(Math.abs(hits[1].score - Math.SQRT1_2) < 1e-9);
  assert.equal(search([2, 0], ["a", "b", "c"], rows, 1, 0).length, 1);
});

test("refuses vectors of another model", () => {
  assert.throws(() => search([1, 0, 0], ["a", "b", "c"], rows, 5, 0));
});

test("shipped vectors match the shipped ids", () => {
  const ids = JSON.parse(readFileSync(new URL("./vectors/ids.json", import.meta.url)));
  const bin = readFileSync(new URL("./vectors/vectors.bin", import.meta.url));
  assert.equal(bin.length, ids.length * 1024);
  assert.equal(new Set(ids).size, ids.length);
});

test("excludes all-zero place vectors even when minScore <= 0", () => {
  const withZero = Int8Array.from([127, 0, 0, 0, 0, 127]);
  assert.deepEqual(
    search([2, 0], ["match", "zero", "ortho"], withZero, 5, 0).map((h) => h.id),
    ["match", "ortho"],
  );
  assert.deepEqual(
    search([2, 0], ["match", "zero", "ortho"], withZero, 5, -1).map((h) => h.id),
    ["match", "ortho"],
  );
});

test("refilling an all-zero row in the same Int8Array makes it searchable", () => {
  const buf = Int8Array.from([127, 0, 0, 0]);
  assert.deepEqual(
    search([1, 0], ["a", "b"], buf, 5, 0).map((h) => h.id),
    ["a"],
  );
  buf[2] = 127;
  assert.deepEqual(
    search([1, 0], ["a", "b"], buf, 5, 0).map((h) => h.id),
    ["a", "b"],
  );
});
