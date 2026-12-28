/** A line of a release's list; `depth` 1 stands under the line before it. */
export type ChangelogItem = { text: string; ja: string | null; depth: 0 | 1 };
export type ChangelogRelease = {
  /** "2026-12-26"; null for what isn't in a release yet */
  date: string | null;
  title: string | null;
  titleJa: string | null;
  groups: { kind: string; items: ChangelogItem[] }[];
};

const RELEASE = /^## \[([^\]]+)\](?: — (.+))?$/;

/**
 * CHANGELOG.md (Keep a Changelog) as data. `ja` holds the Japanese by the English text it
 * translates, so a line that is new or was reworded shows in English, never an old translation.
 */
export function readChangelog(
  markdown: string,
  ja: Record<string, string> = {},
): ChangelogRelease[] {
  const releases: ChangelogRelease[] = [];
  for (const line of markdown.split("\n")) {
    const release = RELEASE.exec(line);
    if (release) {
      const [, name, title = null] = release;
      releases.push({
        date: name === "Unreleased" ? null : name,
        title,
        titleJa: title && (ja[title] ?? null),
        groups: [],
      });
      continue;
    }
    const groups = releases.at(-1)?.groups;
    if (!groups) continue; // the file's own introduction
    const kind = /^### (.+)$/.exec(line)?.[1];
    if (kind) {
      groups.push({ kind, items: [] });
      continue;
    }
    const items = groups.at(-1)?.items;
    const item = /^( {2})?- (.+)$/.exec(line);
    const last = items?.at(-1);
    if (item)
      items?.push({ text: item[2].trim(), ja: null, depth: item[1] ? 1 : 0 });
    // a long line of the file, broken over two
    else if (last && line.trim()) last.text += ` ${line.trim()}`;
  }
  for (const item of releases.flatMap((r) => r.groups.flatMap((g) => g.items)))
    item.ja = ja[item.text] ?? null;
  return releases;
}

const REPO = "https://github.com/r03922123/jp_ski_map/blob/main/";
export const CHANGELOG_URL = `${REPO}CHANGELOG.md`;

export type Inline =
  | { as: "text" | "strong" | "code"; text: string }
  | { as: "link"; text: string; href: string };

/** The bold, code and links of one line. A link to a file of the repository goes to GitHub. */
export function inline(text: string): Inline[] {
  const parts: Inline[] = [];
  let from = 0;
  for (const m of text.matchAll(
    /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g,
  )) {
    if (m.index > from)
      parts.push({ as: "text", text: text.slice(from, m.index) });
    from = m.index + m[0].length;
    if (m[1]) parts.push({ as: "strong", text: m[1].replaceAll("`", "") });
    else if (m[2]) parts.push({ as: "code", text: m[2] });
    else
      parts.push({
        as: "link",
        text: m[3],
        href: /^https:\/\//.test(m[4]) ? m[4] : `${REPO}${m[4]}`,
      });
  }
  if (from < text.length) parts.push({ as: "text", text: text.slice(from) });
  return parts;
}
