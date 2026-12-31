import { runColor, type SkiLineFeature } from "@/components/map/SkiLinesLayer";

export const bands = [
  ["green", "easy", "Green", "初級（緑）"],
  ["red", "intermediate", "Red", "中級（赤）"],
  ["black", "advanced", "Black", "上級（黒）"],
  ["freeride", "freeride", "Freeride", "フリーライド"],
  ["unknown", null, "Unknown", "難易度不明"],
] as const;
export type Band = (typeof bands)[number][0];

// Input is one resort's whole features. Keep every segment for framing, one ID for counting.
export function runGroups(lines: SkiLineFeature[]) {
  const runs = new Map<string, string>();
  for (const { properties: p } of lines)
    if (p.kind === "run" && !runs.has(p.id))
      runs.set(p.id, runColor(p.difficulty));
  const groups = {} as Record<Band, string[]>;
  for (const [band, d] of bands)
    groups[band] = Array.from(runs)
      .filter(([, color]) => color === runColor(d))
      .map(([id]) => id);
  return groups;
}
