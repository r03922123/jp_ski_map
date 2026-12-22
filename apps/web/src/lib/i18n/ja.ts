import type { Messages } from "./en";

export const ja: Messages = {
  // App shell
  appTitle: "白馬スキーマップ",
  appTagline: "白馬バレー現地スキー＆シャトルガイド",
  skipToContent: "本文へスキップ",

  // Language
  langLabel: "言語",
  langEn: "EN",
  langJa: "日本語",

  // Search & categories
  searchPlaces: "場所を検索",
  searchPlacesAria: "ホテルや場所を検索",
  searchFrom: "出発地",
  searchTo: "目的地",
  searchFromAria: "出発地・ホテルや場所を検索",
  searchPlaceholder: "場所を検索、またはマップリンクを貼付",
  clearStart: "出発地をクリア",
  searching: "検索中…",
  searchUnavailable:
    "現在検索できません。Googleマップのリンクを貼るか、地図をタップしてください。",
  noMatches:
    "一致する場所がありません。住所やマップリンクを貼るか、地図をタップしてください。",
  noMatchesTouch:
    "一致する場所がありません。住所やマップリンクを貼るか、地図を長押ししてください。",
  savedAndRecent: "保存済み・最近の検索",
  recent: "最近の検索",
  back: "戻る",

  catResorts: "スキー場",
  catStops: "バス停",
  catFood: "飲食",
  catStays: "宿泊",
  catOnsen: "温泉",

  // Header & trip controls
  planRoute: "経路検索",
  directions: "経路",
  directionsHere: "ここへの経路",
  useAsStart: "出発地にする",
  busesFromHere: "ここからバス",
  closeSelectedPlace: "選択した場所を閉じる",
  closeDirections: "経路検索を閉じる",
  swapEndpoints: "出発地と目的地を入れ替え",
  saved: "保存済み",
  savedPlaces: "保存した場所",
  addDestination: "経由地を追加",
  from: "出発",
  to: "到着",
  planReturn: "帰りの経路",
  pickStartOnMap: "地図で出発地を選択",
  pickDestOnMap: "地図で目的地を選択",
  cancelMapSelection: "地図選択をキャンセル",
  chooseStartOnMap: "地図上で出発地をタップしてください。",
  chooseDestOnMap: "地図上で目的地をタップしてください。",

  // Map controls & layers
  mapLayers: "地図レイヤー",
  busLines: "バス路線",
  liftLines: "リフト・コース",
  cams: "ライブカメラ",
  view3D: "3D",
  shuttleRoute: "シャトル路線",
  allRoutes: "すべての路線",
  allStopPinsVisible: "すべてのバス停ピンが表示されます。",
  useMyLocation: "現在地を使用",
  yourLocation: "現在地",
  locationUnavailable: "このブラウザでは位置情報を利用できません。",
  locationError: "現在地を取得できませんでした。",

  // Bottom sheet
  expandDirections: "パネルを広げる",
  collapseDirections: "パネルをたたむ",
  expandSidePanel: "サイドパネルを開く",
  collapseSidePanel: "サイドパネルを閉じる",

  // Right Now Home (Transit pattern)
  rightNowTitle: "いま・現在地周辺",
  nearYou: "現在地周辺",
  nearHakubaStation: "白馬駅周辺",
  fallbackOriginNote: "位置情報オフ — 白馬駅を基準に表示",
  nearestStop: "最寄りバス停",
  nextDepartures: "次の発車",
  noUpcomingBuses: "現在運行予定のシャトルはありません。",
  loadingDepartures: "発車時刻を読み込み中…",
  inMinutes: (m: number) => (m <= 0 ? "まもなく" : `あと${m}分`),
  walkMin: (m: number) => `徒歩${m}分`,
  chipSkiToday: "今日滑る",
  chipNextBus: "次のバス",
  chipFoodNearby: "近くの飲食",
  chipMyHotel: "宿泊先",
  myHotelNotSet: "★から宿泊先を保存してください",
  todaysSnow: "本日の積雪",
  topResortsBySnow: "積雪トップのスキー場",
  openNow: "営業中",
  closedNow: "クローズ",

  // Modes & Directions (Citymapper pattern)
  travelMode: "移動手段",
  modeBus: "バス",
  modeWalk: "徒歩",
  modeLift: "リフト",
  tagFastest: "最速",
  tagEasiest: "乗換少なめ",
  tagLeastWalking: "徒歩少なめ",
  etaPrefix: "所要 約",
  arrivePrefix: "到着 約",
  startNav: "案内開始",
  startNavAria: "ナビゲーションを開始",
  previewNav: "プレビュー",
  previewNavAria: "ルートをプレビュー",
  findingRoute: "経路を検索中…",
  longWalkNote: "徒歩では距離があります。シャトルバスもご検討ください。",
  winterSpeedNote:
    "通常の道路速度による目安です。積雪時は余裕を持ってお出かけください。",
  routeOptions: "経路候補",
  stepsLabel: "ルート案内",
  showAllSteps: (n: number) => `全${n}ステップを表示`,
  setStartHint:
    "上の検索欄に入力するか、地図をタップして出発地を設定してください。",
  setStartHintTouch:
    "上の検索欄に入力するか、地図を長押しして出発地を設定してください。",

  // Bus Panel
  leaveAfter: "出発時刻",
  freePassOnly: "Hakuba Valleyパス無料路線のみ",
  nightBus: "ナイトバス",
  findingBuses: "シャトルを検索中…",
  busLoadError: "シャトル時刻を読み込めませんでした。",
  noServiceDate: "この日はシャトルバスの運行がありません",
  boardAt: "乗車",
  getOffAt: "降車",
  walkLabel: "徒歩",
  waitLabel: "待ち",
  totalLabel: "合計",
  startBusJourney: "バス案内を開始",
  busPathApprox: "地図上のバス経路は概略です。",
  allLinesAtStop: "このバス停の路線一覧",

  // Resort details & Snow contract (T1)
  details: "詳細",
  lifts: "リフト数",
  gondolas: "ゴンドラ",
  chairLifts: "リフト",
  baseElevation: "ベース標高",
  summitElevation: "山頂標高",
  verticalDrop: "標高差",
  totalRuns: "コース数",
  downhillRuns: "滑走距離",
  skiableArea: "滑走面積",
  runLength: "総滑走距離",
  snowBaseDepth: "山麓積雪",
  snowSummitDepth: "山頂積雪",
  snowNew24h: "新雪",
  snowTemp: "気温",
  snowSource: "データ元",
  snowAsOf: "更新",
  liveCams: (n: number) => `ライブカメラ (${n})`,
  loadingRunsLifts: "コース・リフト情報を読み込み中…",
  failedRunsLifts: "コース・リフト情報を読み込めませんでした。",
  measuredFromOsm: "OpenSkiMap のコース・リフトデータより算出",
  sources: "出典",

  // Sort & Ranking
  sortBy: "並び替え",
  sortWalkTime: "徒歩時間",
  sortRuns: "コース数",
  sortArea: "滑走面積",
  sortRunLength: "総滑走距離",
  maxWalk: "最大徒歩",
  any: "指定なし",
  nightSkiing: "ナイターあり",
  hakubaValleyPass: "Hakuba Valleyパス対象",
  rankingResorts: "スキー場をランキング中…",
  rankingError:
    "スキー場の並び替えに失敗しました。少し待って再試行してください。",
  noResortsMatch: "条件に一致するスキー場がありません。",

  // Explore / Village Guide
  exploreHakuba: "白馬エリアガイド",
  exploreShort: "ガイド",
  hakubaValley: "白馬バレー",
  aroundTheValley: "周辺スポット",
  meetInHakuba: "白馬で待ち合わせ",
  skiPassport: "スキーパスポート",
  closeGuide: "ガイドを閉じる",
  guideRentals: "レンタル",
  guideShops: "ショップ",
  guideFood: "飲食",
  guideOnsen: "温泉",
  guideMeet: "待ち合わせ",
  guidePassport: "パスポート",
  resortsVisited: (n: number, total: number) =>
    `${n} / ${total} スキー場を訪問済み`,
  passportHint: "各スキー場でチェックインしてスタンプを集めましょう。",
  visits: (n: number) => `${n}回訪問`,
  publicMeetingPoint: "待ち合わせ場所",
  meetAtJst: "待ち合わせ日時 (JST)",
  meetPrivacyNote:
    "公開スポットと集合時刻のみ共有されます。出発地は各自で設定します。",
  meetPassed: "この待ち合わせ時刻は過ぎています。新しい時刻を選んでください。",
  changeTime: "時刻を変更",
  planMyRoute: "自分の経路を検索",
  copyLink: "リンクをコピー",
  meetingLinkCopied: "待ち合わせリンクをコピーしました",
  compareWalkGear: "ギアを持って歩く先を比較",
  timeAtStop: "滞在時間",
  showOnMap: "地図",
  meetHere: "ここで集合",
  website: "公式サイト",
  addToWalkingRoute: "徒歩ルートに追加",
  connectAiAssistant: "AIアシスタントと連携",

  // Offline (T5)
  offlineCachedAsOf: (hhmm: string) => `オフライン — ${hhmm}時点のキャッシュ`,
  offlineNoTimestamp: "オフライン — キャッシュデータを表示中",

  // /connect page (T2)
  connectTitle: "AIアシスタントと連携",
  connectSubtitle: (n: number) =>
    `白馬バレーの場所検索・徒歩経路・積雪・スキー場・シャトル時刻の${n}種類の読み取り専用ツールをAIアシスタントに接続します。`,
  connectManualSetup: "その他のアプリでの手動設定",
  connectManualDesc:
    "対応アプリで「Streamable HTTP」を選び、認証を「なし (None)」に設定してください。",
  connectDevNote:
    "ローカルテスト用サーバーです。公開URLは本番マップから開いてください。",
  connectServerUrl: "サーバーURL",
  connectCopyUrl: "URLをコピー",
  connectCopied: "コピーしました",
  connectCopyManual: "選択されたURLを手動でコピーしてください",
  connectRegisteredTools: "登録済み MCP ツール",
  connectToolsLoading: "登録ツールを読み込み中…",
  connectToolsError: "MCPサーバーからツール一覧を取得できませんでした。",
  connectChooseChatApp: "チャットアプリを選ぶ",
  connectChatGptDesc:
    "Web版で プラグイン → + → カスタムMCPサーバーを追加 を開き、上のURLを登録してチャットで選択します。利用可否はプランやワークスペース設定により異なります。",
  connectOtherApps:
    "リモートMCP対応アプリが必要です。チャット欄にURLを貼るだけでは接続されません。",
  connectTryAsking: "質問の例",
  connectSamplePrompt:
    "「ホテル白馬から明日朝8時に八方尾根へ行く場合、徒歩とシャトルバスを比較して」",
  connectPrivacyNote:
    "アシスタントは場所名や座標を白馬スキーマップに送信します。プライバシーのため最寄りのランドマークをご利用ください。バス時刻は時刻表に基づく目安です。",
  connectHelpPrivacy: "ヘルプとプライバシー",
  connectAbout:
    "白馬スキーマップは jie-hong-lin による個人開発の現地ガイドです。混雑時は1分ほど待ってから再試行してください。",
  emailSupport: "メールで問い合わせ",
  privacyPolicy: "プライバシーポリシー",

  // ClaudeHint
  askClaudeTitle: "Claudeにシャトルを聞く",
  askClaudeExample:
    "「ホテル白馬から明日朝8時以降に八方尾根へ行くバスはどれ？」",
  openInClaude: "Claudeで開く",
  watchTour: "紹介動画 · 20秒",
  closeTour: "動画を閉じる",
};
