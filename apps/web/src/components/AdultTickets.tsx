import { adultTickets, checked } from "@/lib/adult-tickets";
import { useI18n } from "@/lib/i18n";

const yen = (value: number) => `¥${value.toLocaleString("en-US")}`;
const jointNames = {
  goryu: ["Goryu", "白馬五竜"],
  hakuba47: ["Hakuba47", "Hakuba47"],
  cortina: ["Cortina", "白馬コルチナ"],
};

export function AdultTickets({ id, now }: { id: string; now: Date }) {
  const { locale, t } = useI18n();
  const ja = locale === "ja";
  const lang = ja ? 1 : 0;
  const fare = adultTickets(id, now);
  if (!fare)
    return (
      <p data-tickets className="m-0 text-sm text-mute">
        {ja ? "大人リフト券・料金未確認" : "Adult tickets · price unverified"}
      </p>
    );
  const { day, half, night, deposit, joint, period } = fare;
  const link = (href: string, label: string) => (
    <a
      className="inline-flex min-h-11 items-center font-semibold text-blue-800 underline"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label} ↗<span className="sr-only"> {t.opensNewTab}</span>
    </a>
  );
  const label =
    period &&
    {
      peak: ["Peak", "繁忙期"],
      early: ["Early season", "初滑り"],
      regular: ["Regular", "通常期"],
      spring: ["Spring", "春スキー"],
    }[period][lang];
  return (
    <details
      key={id}
      data-tickets
      className="rounded-xl bg-slate-50 px-3 text-sm leading-6 text-slate-800"
    >
      <summary className="cursor-pointer py-3 font-bold">
        {ja ? "大人1日券" : "Adult day"} · {yen(day)}{" "}
        {deposit &&
          !fare.depositIncluded &&
          `+ ${yen(deposit)} ${ja ? "保証金" : "deposit"}`}
      </summary>
      <div className="grid gap-1 pb-2">
        <strong>
          2026–27 · {label ?? (ja ? "通常料金" : "Standard rate")} {fare.dates}
        </strong>
        {joint && (
          <div>
            {ja ? "共通券" : "Joint with"} · {jointNames[joint][lang]}
          </div>
        )}
        {half && (
          <div>
            {ja ? "半日" : "Half day"} · {yen(half)} ·{" "}
            {ja ? "午前券 〜" : "Until "}
            {id === "happo-one" ? "12:00" : "13:00"}
            {ja ? " / 午後券 12:00〜" : " or from 12:00"}
          </div>
        )}
        {night && (
          <div>
            {ja ? "ナイター" : "Night"} · {yen(night)} ·{" "}
            {fare.nightSource
              ? "12/29–2/28"
              : night === 2500
                ? ja
                  ? "3/8〜春ナイター"
                  : "Spring from 3/8"
                : ja
                  ? "とおみ・いいもり 18:00–21:30"
                  : "Toomi & Iimori 18:00–21:30"}
            <br />
            {ja ? "当日の営業は要確認" : "Check operation on the day"}
          </div>
        )}
        {deposit && (
          <div>
            {ja ? "返金可能なIC保証金" : "Refundable IC deposit"} ·{" "}
            {yen(deposit)}{" "}
            {fare.depositIncluded
              ? ja
                ? "込"
                : "included"
              : ja
                ? "別"
                : "extra"}
            {fare.excludingDeposit &&
              ` (${ja ? "1日券本体" : "day fare"} ${yen(fare.excludingDeposit)})`}
          </div>
        )}
        {fare.notes && <div>{fare.notes[lang]}</div>}
        {fare.online && (
          <div>
            {ja ? "オンライン" : "Online"} · {fare.online[lang]}
          </div>
        )}
        <div>
          {ja ? "記載のない料金は未確認" : "Unlisted prices unverified"} ·{" "}
          <span className="whitespace-nowrap">
            {ja ? "確認日" : "Checked"} {checked}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-4">
          {link(fare.source, ja ? "公式料金" : "Official rates")}
          {fare.nightSource &&
            link(fare.nightSource, ja ? "ナイター料金" : "Night rates")}
          {fare.buy && link(fare.buy, ja ? "リフト券購入" : "Buy tickets")}
        </div>
      </div>
    </details>
  );
}
