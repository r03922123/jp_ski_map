export type Report = {
  at: string;
  rows: ReadonlyArray<readonly [string, "open" | "closed" | "partial"]>;
};
export function confirmed(ids: string[], report: Report, now: number) {
  const age = now - Date.parse(report.at);
  if (!(age >= 0 && age < 90 * 60000)) return null;
  const open: string[] = [];
  let closed = 0;
  let matched = false;
  const distinct = new Set(ids);
  for (const id of distinct) {
    const states = new Set(
      report.rows.filter(([key]) => key === id).map(([, state]) => state),
    );
    if (states.size) matched = true;
    if (states.size !== 1) continue;
    if (states.has("open")) open.push(id);
    if (states.has("closed")) closed++;
  }
  return matched
    ? { open, unknown: distinct.size - open.length - closed }
    : null;
}
