import type { Resort } from "@/lib/api";

/** A resort's name without the words they all share, for a pin or a table row. */
export function shortResortName(
  name: Resort["name"],
  locale: "en" | "ja",
): string {
  if (locale === "ja")
    return name.ja
      .replace(/^(エイブル|ホワイトリゾート)/, "")
      .replace(
        /(スキー場|スノーフィールド|マウンテンリゾート)(ファミリーパーク)?$/,
        "",
      )
      .replace(/^白馬/, "");
  return name.en
    .replace(/^(ABLE Hakuba |White Resort HAKUBA |Hakuba )/, "")
    .replace(/ (Snow Resort|Snow Field|Mountain Resort|Ski Resort.*)$/, "")
    .replace(/ Onsen$/, "");
}
