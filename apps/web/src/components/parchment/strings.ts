import type { Locale } from "@/lib/i18n";

/** This page's own words. What a number is, and its states, come from the app's dictionary. */
const en = {
  title: "Hakuba Valley",
  oath: "I solemnly swear I'm chasing fresh powder.",
  oathHint: "A map is hidden in this parchment.",
  farewell: "Tracks covered. The mountain keeps our secret.",
  unfold: "Unfold the map",
  skip: "Skip reveal",
  fold: "Fold the map",
  mapLabel: "Illustrated map of the Hakuba Valley ski resorts",
  notToScale: "Illustrated map — not to scale",
  tapResort: "Choose a resort for its snow report.",
  resortsFailed: "Couldn't load the resorts.",
  resortSnow: "Snow report",
  lines: "Shuttle lines",
  direction: "Direction",
  footprints: "Footprints are illustrative. They don't track a bus.",
  noServiceToday: "This line has no service today.",
  stopsInOrder: "Stops, in order",
  openMain: "Open the 3D map",
  seeOnMain: "See it on the 3D map",
  unofficial:
    "An unofficial, fan-inspired page. Not affiliated with or endorsed by any resort, bus operator, author, studio or publisher.",
};

const ja: typeof en = {
  title: "白馬バレー",
  oath: "我ここに誓う、新雪だけを追い求めると。",
  oathHint: "この羊皮紙には地図が隠れています。",
  farewell: "シュプールは消えた。秘密は山だけが知っている。",
  unfold: "地図を広げる",
  skip: "演出をスキップ",
  fold: "地図をたたむ",
  mapLabel: "白馬バレーのスキー場のイラストマップ",
  notToScale: "イラストマップ（縮尺は正確ではありません）",
  tapResort: "スキー場を選ぶと積雪情報が表示されます。",
  resortsFailed: "スキー場を読み込めませんでした。",
  resortSnow: "積雪情報",
  lines: "シャトルバス路線",
  direction: "方向",
  footprints: "足跡はイメージです。バスの現在地ではありません。",
  noServiceToday: "この路線は本日運行がありません。",
  stopsInOrder: "停車順",
  openMain: "3D地図を開く",
  seeOnMain: "3D地図で見る",
  unofficial:
    "ファンによる非公式ページです。スキー場、バス事業者、作家、映画会社、出版社とは一切関係ありません。",
};

export const parchmentWords = (locale: Locale) => (locale === "ja" ? ja : en);
