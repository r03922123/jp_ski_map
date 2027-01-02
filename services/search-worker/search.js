// Exact cosine search. Each place is one int8 row; dividing by its own length undoes the scaling.
// Row inverse norms are cached per Int8Array so warm Worker requests skip N*dim squaring + sqrt.
const invNormCache = new WeakMap();

function getInvNorms(rows, count, dim) {
  let cached = invNormCache.get(rows);
  if (cached && cached.dim === dim && cached.invNorms.length === count) return cached.invNorms;
  const invNorms = new Float64Array(count);
  let hasZero = false;
  for (let i = 0, at = 0; i < count; i++, at += dim) {
    let sq = 0;
    let j = 0;
    const end8 = dim - 7;
    for (; j < end8; j += 8) {
      const r0 = rows[at + j],
        r1 = rows[at + j + 1],
        r2 = rows[at + j + 2],
        r3 = rows[at + j + 3],
        r4 = rows[at + j + 4],
        r5 = rows[at + j + 5],
        r6 = rows[at + j + 6],
        r7 = rows[at + j + 7];
      sq += r0 * r0 + r1 * r1 + r2 * r2 + r3 * r3 + r4 * r4 + r5 * r5 + r6 * r6 + r7 * r7;
    }
    for (; j < dim; j++) {
      const r = rows[at + j];
      sq += r * r;
    }
    if (sq > 0) {
      invNorms[i] = 1 / Math.sqrt(sq);
    } else {
      invNorms[i] = Number.NaN;
      hasZero = true;
    }
  }
  if (!hasZero) invNormCache.set(rows, { dim, invNorms });
  return invNorms;
}

export function search(query, ids, rows, k, minScore) {
  const dim = query.length;
  const count = ids.length;
  if (rows.length !== count * dim) throw new Error("vectors do not match ids or the model");

  let qSq = 0;
  for (let j = 0; j < dim; j++) {
    const v = query[j];
    qSq += v * v;
  }
  if (k <= 0 || !(qSq > 0)) return [];
  const invQLen = 1 / Math.sqrt(qSq);
  const qNorm = new Float64Array(dim);
  for (let j = 0; j < dim; j++) qNorm[j] = query[j] * invQLen;

  const invNorms = getInvNorms(rows, count, dim);
  const top = [];
  const end8 = dim - 7;

  for (let i = 0, at = 0; i < count; i++, at += dim) {
    const invNorm = invNorms[i];
    if (!(invNorm > 0)) continue;
    let dot = 0;
    let j = 0;
    for (; j < end8; j += 8) {
      dot +=
        qNorm[j] * rows[at + j] +
        qNorm[j + 1] * rows[at + j + 1] +
        qNorm[j + 2] * rows[at + j + 2] +
        qNorm[j + 3] * rows[at + j + 3] +
        qNorm[j + 4] * rows[at + j + 4] +
        qNorm[j + 5] * rows[at + j + 5] +
        qNorm[j + 6] * rows[at + j + 6] +
        qNorm[j + 7] * rows[at + j + 7];
    }
    for (; j < dim; j++) dot += qNorm[j] * rows[at + j];
    const score = dot * invNorm;
    if (score >= minScore && (top.length < k || score > top[top.length - 1].score)) {
      let pos = top.length;
      while (pos > 0 && top[pos - 1].score < score) pos--;
      top.splice(pos, 0, { id: ids[i], score });
      if (top.length > k) top.pop();
    }
  }
  return top;
}
