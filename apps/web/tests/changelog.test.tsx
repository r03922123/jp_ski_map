import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import ChangelogPage from "@/app/changelog/page";
import { Changelog } from "@/components/Changelog";
import { inline, readChangelog } from "@/lib/changelog";
import { I18nProvider } from "@/lib/i18n";
import { ja } from "@/lib/i18n/ja";

afterEach(() => localStorage.clear());

const FILE = `# Changelog

About this file.
- not an entry

## [Unreleased]

### Added
- **One** thing,
  over two lines ([SPEC](docs/HANDOFF.md)).
  - Under it

## [2026-12-26] — A title

### Fixed
- Two
`;

it("reads releases, groups, broken lines and the lines under a line", () => {
  const [latest, old] = readChangelog(FILE, { Two: "二", "A title": "題" });
  expect(latest).toMatchObject({ date: null, title: null });
  expect(latest.groups).toEqual([
    {
      kind: "Added",
      items: [
        {
          text: "**One** thing, over two lines ([SPEC](docs/HANDOFF.md)).",
          ja: null,
          depth: 0,
        },
        { text: "Under it", ja: null, depth: 1 },
      ],
    },
  ]);
  expect(old).toMatchObject({ date: "2026-12-26", titleJa: "題" });
  expect(old.groups[0].items[0].ja).toBe("二");
});

it("sends a link to a file of the repository to GitHub", () => {
  expect(inline("**B** `c` [d](docs/harness.md) [e](https://e.org)")).toEqual([
    { as: "strong", text: "B" },
    { as: "text", text: " " },
    { as: "code", text: "c" },
    { as: "text", text: " " },
    {
      as: "link",
      text: "d",
      href: "https://github.com/r03922123/jp_ski_map/blob/main/docs/harness.md",
    },
    { as: "text", text: " " },
    { as: "link", text: "e", href: "https://e.org" },
  ]);
});

it("shows every line of CHANGELOG.md", () => {
  const { container } = render(<ChangelogPage />);
  const lines = readFileSync("../../CHANGELOG.md", "utf8").match(/^ *- /gm);
  expect(container.querySelectorAll("li")).toHaveLength(lines?.length ?? 0);
  expect(container.querySelectorAll("[data-release]").length).toBeGreaterThan(
    7,
  );
});

// a pull request adds its line in English: that must not fail, nor hide the line
it("says so, and shows the English, where a line has no Japanese yet", async () => {
  localStorage.setItem("hakuba:locale", "ja");
  render(
    <I18nProvider>
      <Changelog releases={readChangelog(FILE, { Two: "二" })} />
    </I18nProvider>,
  );
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
    "更新履歴",
  );
  expect(screen.getByText("Under it")).toHaveAttribute("lang", "en");
  expect(screen.getByText("二")).toHaveAttribute("lang", "ja");
  expect(screen.getByText("2026年12月26日")).toBeVisible();
  expect(
    screen.getByText(ja.changelogEnglish as string, { exact: false }),
  ).toBeVisible();
});
