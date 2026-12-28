import { existsSync, readFileSync } from "node:fs";
import type { Metadata } from "next";
import { Changelog } from "@/components/Changelog";
import { readChangelog } from "@/lib/changelog";
import { changelogJa } from "@/lib/i18n/changelog-ja";

export const metadata: Metadata = { title: "Changelog · Hakuba Ski Map" };

// Read once, when the page is built. A deploy puts the file beside the app
// (scripts/deploy-vercel.sh); in the repository it is at the root.
const FILE = ["CHANGELOG.md", "../../CHANGELOG.md"].find((f) => existsSync(f));

/** /changelog: the repository's CHANGELOG.md (SPEC-web-app v1.42). */
export default function ChangelogPage() {
  if (!FILE) throw new Error("CHANGELOG.md is missing from this build");
  return (
    <Changelog
      releases={readChangelog(readFileSync(FILE, "utf8"), changelogJa)}
    />
  );
}
