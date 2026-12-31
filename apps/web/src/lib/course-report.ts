type Report = {
  at: string;
  rows: ReadonlyArray<readonly [string, "open" | "closed" | "partial"]>;
};
// Manual course table check (not the separately timed lift table).
// East and North follow the matching lift corridors. White Ribbon is on the village side.
export const iwatake: Report = {
  at: "2026-12-31T07:40:00+09:00",
  rows: [
    ["a25a3073c745e03b0b5d57080387cb841f64a311", "open"],
    ["afb14021b14d0edd4950e4d826c2dbd0315b1245", "open"],
    ["f4638309de35ede07853f253055d3e5bd82dc0a5", "closed"],
  ],
};
export function confirmed(ids: string[], report: Report, now: number) {
  const age = now - Date.parse(report.at);
  if (!(age >= 0 && age < 90 * 60000)) return null;
  const open: string[] = [];
  let closed = 0;
  const distinct = new Set(ids);
  for (const id of distinct) {
    const states = new Set(
      report.rows.filter(([key]) => key === id).map(([, state]) => state),
    );
    if (states.size !== 1) continue;
    if (states.has("open")) open.push(id);
    if (states.has("closed")) closed++;
  }
  return open.length + closed
    ? { open, unknown: distinct.size - open.length - closed }
    : null;
}
