// Exact cosine search. Each place is one int8 row; dividing by its own length undoes the scaling.
export function search(query, ids, rows, k, minScore) {
  const dim = query.length;
  if (rows.length !== ids.length * dim) throw new Error("vectors do not match ids or the model");
  const queryLength = Math.hypot(...query);
  const hits = [];
  for (let i = 0; i < ids.length; i++) {
    let dot = 0;
    let square = 0;
    for (let j = 0, at = i * dim; j < dim; j++, at++) {
      dot += query[j] * rows[at];
      square += rows[at] * rows[at];
    }
    const score = dot / (queryLength * Math.sqrt(square));
    if (score >= minScore) hits.push({ id: ids[i], score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, k);
}
