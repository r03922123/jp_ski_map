import type { Report } from "@/lib/course-report";

// East and North follow the matching lift corridors. White Ribbon is on the village side.
const courses = [
  ["イーストゲレンデ", "area9", "a25a3073c745e03b0b5d57080387cb841f64a311"],
  ["ノースゲレンデ", "area8", "afb14021b14d0edd4950e4d826c2dbd0315b1245"],
  ["ホワイトリボンコース", "area3", "f4638309de35ede07853f253055d3e5bd82dc0a5"],
] as const;

export function parseIwatake(html: string): Report | null {
  const stamp = html.match(
    /class="course_update_data">(\d{4}\.\d\d\.\d\d) (\d\d:\d\d)</,
  );
  if (!stamp) return null;
  const at = `${stamp[1].replaceAll(".", "-")}T${stamp[2]}:00+09:00`;
  if (
    !Number.isFinite(Date.parse(at)) ||
    new Date(Date.parse(at) + 9 * 3600000).toISOString().slice(0, 16) !==
      at.slice(0, 16)
  )
    return null;
  const rows: Report["rows"][number][] = [];
  for (const table of html.matchAll(
    /<table [^>]*id="course_states_list_(?:mountain|village)"[^>]*>([\s\S]*?)<\/table>/g,
  )) {
    for (const tr of table[1].split("</tr>")) {
      const course = courses.find(
        ([name, key]) =>
          tr.includes(`>${name}</a>`) && tr.includes(`id="${key}"`),
      );
      if (!course) continue;
      const cells = tr.split("</td>");
      const state = cells[1] ?? "";
      if (state.includes('class="course_state ng">×'))
        rows.push([course[2], "closed"]);
      else if (
        state.includes('class="course_state ok">◯') &&
        cells.at(-2)?.trim() === "<td>"
      )
        rows.push([course[2], "open"]);
      else if (
        state.includes('class="course_state mid"') ||
        state.includes('class="course_state ok">◯')
      )
        rows.push([course[2], "partial"]);
    }
  }
  return rows.length ? { at, rows } : null;
}
