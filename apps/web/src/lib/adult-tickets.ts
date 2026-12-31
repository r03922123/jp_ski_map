import { nowInHakuba } from "@/lib/depart-at";

// Posted amounts, including deposits where stated. ADR-0003's separate
// ranking amount is recorded only when the catalogue documents it.
export const checked = "2026-12-31";
type Fare = {
  source: string;
  buy?: string;
  joint?: "goryu" | "hakuba47" | "cortina";
  day: number;
  deposit?: number;
  depositIncluded?: boolean;
  excludingDeposit?: number;
  half?: number;
  night?: number;
  nightSource?: string;
  dates?: string;
  period?: "peak" | "early" | "regular" | "spring";
  notes?: [string, string];
  online?: [string, string];
};
const joint = {
  buy: "https://goryu47.com/online-liftpass.html",
  deposit: 500,
  depositIncluded: true,
};
const happo = {
  source: "https://www.happo-one.jp/ticket/",
  buy: "https://www.happo-one.jp/ticket/onlineticket",
};
const tsugaike = {
  source: "https://www.tsugaike.gr.jp/snow/price",
  buy: "https://tsugaike.nippon-ski.com/ja/lift-ticket.html",
};
const norikura = "https://www.hakunori.com/ticket/?id=lift";

// One date in Japan. Where no closing date is published, stop displaying on
// March 14 (our review cutoff, not an assertion about the resort's season).
export function adultTickets(id: string, now: Date): Fare | null {
  const date = nowInHakuba(now).slice(0, 10);
  if (id === "jp:niseko-united" || id === "jp:niseko-moiwa-ski-resort") {
    if (date < "2026-11-28" || date > "2027-04-04") return null;
    if (id === "jp:niseko-united") {
      const early = date < "2026-12-12",
        peak = date >= "2026-12-24" && date < "2027-03-01",
        spring = date > "2027-03-22";
      return {
        source: "https://www.niseko.ne.jp/en/lift/",
        buy: early ? undefined : "https://www.niseko.ne.jp/en/online-liftpass/",
        period: early ? "early" : peak ? "peak" : spring ? "spring" : "regular",
        dates: early
          ? "11/28–12/11"
          : peak
            ? "12/24–2/28"
            : spring
              ? "3/23–4/4"
              : date < "2027"
                ? "12/12–12/23"
                : "3/1–3/22",
        day: early || spring ? 8800 : peak ? 13500 : 12600,
        notes: early
          ? ["All Mountain · no online sales", "全山共通・オンライン販売なし"]
          : spring
            ? ["All Mountain", "全山共通"]
            : [
                "All Mountain · includes night skiing when operating",
                "全山共通・ナイター営業時は利用可",
              ],
      };
    }
    if (date === "2027-03-01" || date === "2027-03-02") return null;
    const early = date < "2026-12-19",
      spring = date >= "2027-03-03";
    const hours = early ? "¥9,600" : spring ? "¥7,800" : "¥12,000";
    const web = early ? "¥9,300" : spring ? "¥7,500" : "¥11,700";
    return {
      source: "https://niseko-moiwa.jp/lift-pass/",
      period: early ? "early" : spring ? "spring" : "regular",
      dates: early ? "11/28–12/18" : spring ? "3/3–4/4" : "12/19–2/28",
      day: early ? 10400 : spring ? 8400 : 13000,
      notes: [
        `Moiwa only · ages 19–64 · no deposit · 4 consecutive hours ${hours}`,
        `モイワ限定・19〜64歳・保証金なし・連続4時間 ${hours}`,
      ],
      online: [`Advance day ${web}`, `前売1日券 ${web}`],
    };
  }
  if (date < "2026-12-01" || date > "2027-05-05") return null;
  const reviewDue = date > "2027-03-14";
  switch (id) {
    case "jigatake":
      return reviewDue
        ? null
        : {
            source: "https://www.jiigatake.com/",
            day: 5500,
            notes: [
              "Weekday rate ¥4,900 · check exclusions",
              "平日券 ¥4,900（除外日要確認）",
            ],
          };
    case "kashimayari":
      return date < "2026-12-12" || date > "2027-03-22"
        ? null
        : {
            source: "https://www.kashimayari.net/snow/tickets/",
            day: 6200,
            deposit: 1000,
            dates: "12/12–3/22",
            buy: "https://www.asoview.com/channel/tickets/pRH8SJjLMr/",
            notes: [
              "University age and up · no half day. Nagano residents ¥4,700 with photo ID showing address.",
              "大学生以上・半日券なし。長野県民 ¥4,700（住所入り顔写真付き身分証）",
            ],
          };
    case "sanosaka":
      return date < "2026-12-18" || date > "2027-03-22"
        ? null
        : {
            source: "https://sanosaka.jp/lift/",
            buy: "https://www.asoview.com/channel/tickets/fjihv71LY4/",
            day: 5700,
            dates: "12/18–3/22",
            notes: ["5 h ¥5,200 · 3 h ¥4,400", "5時間 ¥5,200・3時間 ¥4,400"],
            online: [
              "Advance day ¥5,300 · 5 h ¥4,900 · 3 h ¥4,100",
              "事前購入 1日 ¥5,300・5時間 ¥4,900・3時間 ¥4,100",
            ],
            ...(date >= "2026-12-29" &&
              date <= "2027-02-28" && {
                night: 3800,
                nightSource: "https://sanosaka.jp/nightski/",
              }),
          };
    case "goryu":
    case "hakuba47": {
      // The joint window rate runs from March 15 to season close.
      // Review again before April, without claiming a closing date.
      if (date > "2027-03-31") return null;
      const spring = date >= "2027-03-15";
      const early = date <= "2026-12-15";
      const goryu = id === "goryu";
      return {
        ...joint,
        source: goryu
          ? "https://www.hakubagoryu.jp/ski/pricing/lift-tickets/"
          : "https://hakuba47.co.jp/ja/lift-tickets/",
        joint: goryu ? "hakuba47" : "goryu",
        ...(spring
          ? { period: "spring" as const, dates: "3/15–", day: 9000 }
          : early
            ? { period: "early" as const, dates: "≤12/15", day: 9000 }
            : {
                period: "regular" as const,
                dates: "12/16–3/14",
                day: 10000,
                excludingDeposit: 9500,
                half: 8500,
                online:
                  date >= "2027-03-10"
                    ? undefined
                    : ([
                        "New ¥9,500 incl. deposit · existing IC reload ¥8,200",
                        "新規 ¥9,500（保証金込）・ICチャージ ¥8,200",
                      ] as [string, string]),
              }),
        notes: [
          "Ages 23–64 · window day valid on purchase date",
          "23〜64歳・窓口1日券は購入当日のみ",
        ],
        ...(goryu &&
          !early &&
          !spring && { night: date < "2027-03-08" ? 6500 : 2500 }),
      };
    }
    case "happo-one": {
      const early = date <= "2026-12-18";
      const spring = date > "2027-03-22";
      return {
        ...happo,
        period: early ? "early" : spring ? "spring" : "regular",
        dates: early ? "12/1–12/18" : spring ? "3/23–5/5" : "12/19–3/22",
        day: early || spring ? 6400 : 9800,
        half: early || spring ? undefined : 8100,
        notes: ["Ages 18–64", "18〜64歳"],
        online:
          early || spring
            ? ["IC reload ¥6,200", "ICチャージ ¥6,200"]
            : ["IC reload ¥9,500", "ICチャージ ¥9,500"],
      };
    }
    case "iwatake":
      return reviewDue
        ? null
        : {
            source:
              "https://iwatake-mountain-resort.com/2026/10/25/2026-2027%e6%97%a9%e5%89%b2%e3%83%aa%e3%83%95%e3%83%88%e5%88%b8%e3%80%80%e8%b2%a9%e5%a3%b2%e4%b8%ad%ef%bc%81",
            day: 7500,
            deposit: 1000,
            buy: "https://ticket.nippon-ski.com/ja/iwatake-xid-1.html",
            online: [
              "Advance · My Number card linked to xID ¥6,500 · other listed sites ¥6,800",
              "前売 マイナ割（xID連携）¥6,500・他サイト ¥6,800",
            ],
          };
    case "tsugaike": {
      const early = date <= "2026-12-11";
      const spring = date > "2027-03-22";
      return {
        ...tsugaike,
        day: early || spring ? 8000 : 9800,
        period: early ? "early" : spring ? "spring" : "regular",
        dates: early ? "≤12/11" : spring ? "3/23–5/5" : "12/12–3/22",
        half: early || spring ? undefined : 7800,
        online: [
          "Link My Number card to xID · new / eligible used IC reload ¥7,000 / ¥6,800 · Nagano ¥6,900 / ¥6,700. Up to 3 per account per order.",
          "マイナンバーカードとxIDの連携必須。新規 / 対象の使用済みICチャージ ¥7,000 / ¥6,800。長野県内 ¥6,900 / ¥6,700。1アカウント1会計3枚まで。",
        ],
      };
    }
    case "norikura":
      if (date < "2026-12-12" || date > "2027-04-04") return null;
      if (date <= "2026-12-18")
        return {
          source: norikura,
          day: 5500,
          dates: "12/12–12/18",
          period: "early",
        };
      if (date > "2027-03-14")
        return {
          source: norikura,
          day: 5500,
          dates: "3/15–4/4",
          period: "spring",
          notes: ["Wakaguri only from 3/22", "3/22以降は若栗側のみ"],
        };
      return {
        source: norikura,
        joint: "cortina",
        day: 6500,
        dates: "12/19–3/14",
        period: "regular",
        notes: [
          "4 h from first gate ¥5,800 · excludes Cortina nights",
          "初回ゲートから4時間 ¥5,800・コルチナナイター不可",
        ],
      };
    default:
      return null;
  }
}
