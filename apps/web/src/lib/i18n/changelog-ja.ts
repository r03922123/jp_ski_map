/**
 * CHANGELOG.md in Japanese, by the English text of each line (src/lib/changelog.ts). A line that
 * isn't here, or whose English has changed since, shows in English.
 */
export const changelogJa: Record<string, string> = {
  '**Heavy snow shows as snow.** An hour of heavy snow was called "cloudy", with no snow falling on the map. Clear skies, thin clouds, light rain and heavy rain that Weathernews gives a code of their own are right now too.':
    "**大雪を「雪」と表示します。** これまで大雪の時間帯が「曇り」と表示され、地図にも雪が降りませんでした。ウェザーニュースが専用のコードで伝える快晴・うすぐもり・小雨・大雨も正しく表示します。",
  "**One lift on hold no longer hides a resort's whole lift report.** A lift the resort lists as HOLD or STAND BY counts among its lifts, not among those running, and the others show as reported.":
    "**待機中のリフトが1本あっても、スキー場のリフト情報が消えなくなりました。** スキー場が HOLD や STAND BY と伝えるリフトは、全体の本数には含め、運行中には数えません。ほかのリフトは発表どおりに表示します。",
  "**Niseko United shows missing area reports as unknown.** A single open area can no longer make the entire resort appear fully open.":
    "**ニセコ全山で情報のないエリアは「営業状況は不明」と表示します。** 1エリアだけが全面滑走可と報告しても、全山が全面滑走可とは表示しません。",
  '**Hakuba snow-surface chips are stricter and classify Japanese reports directly**: broad terms such as "Dry Snow" / 「乾雪」 and "Hard Pack" now show their exact reported words without a "Powder" chip, while verified Japanese terms such as 「粉雪」 and 「圧雪」 classify directly from the report text.':
    "**白馬の雪質ラベルをより正確にしました**: 「Dry Snow」「乾雪」「Hard Pack」のような幅の広い表現には「粉雪」のチップを付けず原文をそのまま表示し、「粉雪」「圧雪」など確認済みの日本語表現は原文から直接分類します。",
  "**Hourly wind, sky conditions and a \"Weather this hour\" forecast for resorts across Japan**: Open-Meteo now supplies summit wind speed, wind direction and sky weather codes for resorts not listed by Weathernews (and as fallback), and every resort's full report shows this hour's forecast weather separately from reported observations with its own source and time.":
    "**全国のスキー場で時間ごとの風・天気と「この1時間の天気」予報を表示**: ウェザーニュース未掲載のスキー場（および代替時）でも、Open-Meteo から山頂の風速・風向・天気コードを取得するようになりました。詳しいレポートでは、この1時間の予報を観測値と分けて情報源・時刻付きで表示します。",
  '**Niseko United\'s opening status and Weathernews timestamps**: multi-area resorts now say "All runs open" only when every area reports all runs open (and "Some runs open" when areas differ), and Weathernews times are labelled "Checked" rather than "Updated" because the feed gives no resort update time.':
    "**ニセコユナイテッドの滑走状況とウェザーニュースの時刻表示**: 複数エリアを持つスキー場で「全面滑走可」と表示するのは全エリアが全面滑走可のときだけにし、エリアごとに状況が異なるときは「一部滑走可」と表示します。また、ウェザーニュースの一覧にはスキー場の更新時刻がないため、「更新」ではなく「確認」と表示します。",
  "**The 3D table keeps the real sun** at the turn of the hour even when a device's clock is slightly behind the server's, instead of falling back to the room lamp for a minute.":
    "**3D テーブルの太陽の位置**が、端末の時計がサーバーより少し遅れていても正時の切り替え時に途切れず、1分間ランプ光へ切り替わることがなくなりました。",
  "**Sayama Ski Area** now says there is no forecast, instead of failing and retrying a forecast it cannot have.":
    "**狭山スキー場**では、取得できない予報の読み込み失敗や再試行の代わりに、予報がないことを表示します。",
  '**Saved ski resorts that have left the map** now say so when you tap "See … on the map", instead of closing Saved with nothing shown.':
    "**地図から外れた保存済みスキー場**で「地図で見る」を押すと、何も表示せず保存済みを閉じる代わりに、現在地図に掲載されていないことを案内します。",
  "**A slow 3D map can switch to the flat map sooner** when the camera stops. A brief loading pause still gets a second check.":
    "**3D 地図の描画が遅いとき、カメラの停止後に平面地図へより早く切り替わるようになりました**。読み込み中の一時的な遅れは、もう一度確認します。",
  "**Pressing Back works right away** if a 3D map fails to load while the Saved list is open: Safari no longer leaves an extra step behind.":
    "**保存済みリストを開いたまま 3D 地図の読み込みに失敗しても、戻るボタンがすぐ効きます**：Safari で余分な履歴が残らなくなりました。",
  "**The resort list's three-day bars all come from one forecast.** When a forecast failed for some resorts, neighbouring rows could be on different forecasts; now every row uses the one that covers the list best, and a day it lacks shows —.":
    "**スキー場一覧の3日間の棒グラフは、すべて同じ予報から作ります**。一部のスキー場で予報が取れないとき、隣り合う行が別々の予報になることがありました。今は一覧全体をいちばん多くカバーする予報に揃え、その予報にない日は「—」と表示します。",
  "**The 3D table freezes far less on slow graphics** when you change what it shows. It waits for the last picture to be finished before it draws the next.":
    "**描画の遅い端末で、表示を切り替えても3D テーブルが固まりにくくなりました**。前の画面を描き終えてから、次を描きます。",
  "**Every resort's 3D table and parchment slopes open in browsers that protect against tracking** by changing what a page reads back from a canvas. When a table can't open, the resort's card says why.":
    "**トラッキング防止のためにページのキャンバスの読み取り結果を変えるブラウザでも、全国のスキー場の3Dテーブルと羊皮紙の斜面が開きます**。テーブルを開けないときは、スキー場のカードに理由を表示します。",
  "**Tonight's snowfall agrees with the hours below it.** Once a night or a day has begun, a resort's card gives the snow still to come and says for which hours, with the whole night in a smaller line. The resort list, the snow bars and the 3D map count only the snow still to come.":
    "**今夜の降雪量が時間ごとの予報と一致します**。夜間や日中の時間帯に入ると、スキー場のカードにこれから降る量と対象の時間を表示し、夜間全体の量は小さく添えます。スキー場の一覧、積雪の棒グラフ、3D マップも、これから降る量だけを数えます。",
  "**Gokase Highland is off the map**: its own site says skiing ended for good on 8 July 2026.":
    "**五ヶ瀬ハイランドを地図から外しました**。公式サイトによると、2026年7月8日でスキー場の営業を終了しました。",
  '**Google Maps from a resort\'s or a hotel\'s card**: "Nearby restaurants" and "Directions" open Google Maps at that place. On a phone, a resort has them in its full report.':
    "**スキー場や宿泊先のカードから Google マップへ**移動できます。「近くのレストラン」と「経路」で、その場所を Google マップで開きます。スマートフォンでは、スキー場の詳しいレポートにあります。",
  "**A resort outside Hakuba leads to its own site**, where we know one, for lift status, cameras and a trail map, which nobody we read has. The link is on its card's full report and on its parchment sheet.":
    "**白馬以外のスキー場から公式サイトへ**すぐに移動できます（サイトが分かっている場合）。リフトの運行状況・ライブカメラ・コースマップは、参照している情報源にないためです。リンクは詳しいレポートと羊皮紙の地図にあります。",
  '**"Rain likely" no longer comes up in snow showers**: the weather model counts them among its showers, so a card could say rain at −15 °C.':
    "**にわか雪を「雨の見込み」と表示しなくなりました**。気象モデルがにわか雨に含めて数えるため、−15 °Cでも雨と出ることがありました。",
  "**Resorts outside Hakuba have a full report**: the slope with its 0 °C line, new snow of the past days and the days to come, the forecast hour by hour, and Save and Share. New snow there is a weather model's estimate and says so, for nobody reports it.":
    "**白馬以外のスキー場にも詳しいレポート**を用意しました。0 °Cの高さを示す斜面の断面、過去とこれからの新雪、時間ごとの予報に加え、保存と共有もできます。新雪の発表がないため気象モデルの推定値を使い、そう明記しています。",
  "**Their 3D tables have the layers of Hakuba's**: weather, new snow, runs open and sunlight by the hour, with a line on the resort now, and wind where its direction is known.":
    "**白馬以外の3D模型にも白馬と同じ表示**を加えました。天気、新雪、滑走状況、時間ごとの日当たりと、スキー場の今の様子が見られます。風は向きが分かる場合に描きます。",
  "**Their parchment maps have peaks, huts, lakes, rivers and paths**, and new snow and the coming ski day in the report.":
    "**白馬以外の羊皮紙の地図に山頂、山小屋、湖、川、小道**を描きました。レポートには新雪と次の滑走日の予報も載せています。",
  "**The flat map shades the mountains** round every ski resort in Japan, not only Hakuba's.":
    "**平面の地図で全国のスキー場の山に陰影**を付けました。これまでは白馬だけでした。",
  "**Every ski resort in Japan** is on the map: 489 more, with search, a forecast, and runs, lifts and reported snow where the sources have them. The **Japan** button shows them all. Trips and buses are still for Hakuba Valley.":
    "**日本全国のスキー場**を地図に追加しました（新たに489か所）。検索と予報に加え、情報源にある場合はコース、リフト、積雪の発表値も表示します。**全国**ボタンで一覧できます。経路とバスは引き続き白馬バレーのみです。",
  "**Low ski hills stand out on their 3D table and parchment map**: their heights are drawn up to three times, and the parchment says so. An indoor slope no longer offers either map.":
    "**低い丘のスキー場も3D テーブルと羊皮紙の地図で見やすくなりました**。高さを最大3倍に強調し、羊皮紙の地図にはその倍率を記しています。屋内スキー場では、この2つの地図を案内しなくなりました。",
  "**The dots of all Japan by keyboard**: Tab to the list of resorts in view, choose with the arrow keys and open with Enter.":
    "**全国のスキー場をキーボードで選べます**。Tabで表示中のスキー場の一覧に移り、矢印キーで選んでEnterで開きます。",
  "**A resort's forecast comes sooner**: a source that hangs no longer holds up the other one, and what it adds follows a moment later.":
    "**スキー場の予報が早く表示されます**。応答の遅い情報源を待たずにもう一方を表示し、遅れた分はあとから加わります。",
  "**A 3D table and a parchment map for every ski resort in Japan**: a resort's card opens both. The parchment is darker where the reported snow is deeper.":
    "**日本全国のスキー場の3D テーブルと羊皮紙の地図**を追加しました。どちらもスキー場のカードから開けます。羊皮紙の地図では、発表された積雪が深いほど濃く描きます。",
  "**Shuttle times come back** after the phone loses its signal: the app asks again by itself, and a failed load has a **Try again** button.":
    "電波が途切れたあとも**シャトルの時刻が表示されます**。アプリが自動で再取得し、読み込めなかったときは**もう一度**ボタンが出ます。",
  "**The 3D table stays** on a phone that only stutters while a resort loads. One slow second, or a few long pauses in it, used to turn it into the flat map for a day.":
    "スキー場の読み込み中に一瞬重くなるだけのスマートフォンでは、**3Dの模型がそのまま残ります**。以前は1秒重いだけでも、長い引っかかりが数回あるだけでも、丸一日平らな地図になっていました。",
  "**The slope drawing at resorts served by a ropeway**: Asahidake and Hakkoda Ropeway now have one, and four others show the ropeway's full height.":
    "**ロープウェイで滑るスキー場の斜面の断面**を直しました。旭岳と八甲田ロープウェーにも断面が付き、ほかの4か所はロープウェイの高さまで描きます。",
  "**New snow by day** separates five days of resort reports, today and the three forecast ski days in each full report.":
    "スキー場の詳細に**日別の新雪量**を追加しました。過去5日間の発表値、今日の値、3日分の予報を区別して表示します。",
  "**Offline pack** lists saved terrain and data files with sizes and dates. Open Map layers to check them or save again.":
    "**オフライン保存**で地形とデータのサイズや保存日時を確認できます。地図レイヤーから開いて再保存できます。",
  "**Bus fares** show the adult price for each ride and when a pass or transfer applies.":
    "**バス運賃**に、各乗車の大人料金とリフト券や乗り換えの適用条件を表示します。",
  "**Leave by** shows when to start walking to the first stop on a selected bus trip.":
    "バスの経路を選ぶと、最初のバス停に向けて歩き始める**出発の目安**が表示されます。",
  "**Bear paws on the parchment map**: the footprints that walk a shuttle line or a trip are now a bear's.":
    "**羊皮紙の地図にクマの足跡**：シャトルバスの路線や移動をたどる足跡が、クマの足跡になりました。",
  "**Shuttles on the 3D table**: the shuttle layer now shows each bus where the timetable puts it at this minute, with its line's name, and when the next one leaves if none is out. It is not GPS, so a late bus is somewhere else.":
    "**3D テーブルのシャトル**：シャトルの表示で、時刻表から見て今いるはずの場所に、路線名つきで各バスを示します。走っている便がなければ次の発車時刻を示します。GPS ではないため、遅れているバスの実際の位置とは異なります。",
  "**A tap from a long walk to the buses**: when a walk takes over 45 minutes, a **See buses** button opens the buses for the same trip.":
    "**長い徒歩からバスへワンタップ**：徒歩が 45 分を超えるとき、「バスを見る」ボタンで同じ行き先のバスを開けます。",
  "**A resort found by search** opens on the 3D table like one picked from the list, with the panel out of the way.":
    "**検索で選んだスキー場**：一覧から選んだときと同じように 3D テーブル上で開き、パネルは閉じます。",
  "**The lake above Tsugaike** has its English name, Hakuba Oike Pond, on the parchment map.":
    "**栂池の上の白馬大池**：羊皮紙の地図の英語表示で、英語名（Hakuba Oike Pond）になりました。",
  "**Shuttle trips on the parchment map**: pick From and To and see the trip in ink, with each ride, the change stop and the wait. The words beside it give the times, the fare of each ride and the source.":
    "**羊皮紙の地図でシャトルバスの移動を表示**：出発と到着を選ぶと、乗る便、乗り換えの停留所、待ち時間をインクで描きます。時刻、1乗車ごとの運賃、出典は文章でも確認できます。",
  '**Snow forecasts as a range**: when two forecasts differ, a resort\'s page shows both ends, such as "13–30 cm", and what each one says. The three bars in the resort list now all come from one forecast.':
    "**降雪予報を幅で表示**：2 つの予報が違うとき、スキー場のページに「13–30 cm」のように両端と、それぞれの予報の数字を表示します。スキー場一覧の 3 本の棒は、すべて同じ予報の数字になりました。",
  "**Darker ink on the parchment map**: the shuttle lines, and the runs of resorts without a report, are easier to read on the paper.":
    "**羊皮紙の地図のインクを濃くしました**：シャトルバスの路線と、発表のないスキー場のコースが読みやすくなりました。",
  "**The MCP tools say why they have no answer**: one of six codes and what to do next, instead of an empty result. The last bus having gone is told apart from a day without buses, and a trip from Nagano is refused rather than routed ([SPEC-agent-tools](docs/specs/SPEC-agent-tools.md)).":
    "**MCP ツールが、答えられない理由を伝えます**：空の結果ではなく、6 種類のコードのどれかと次にできることを返します。最終バスが出た後と、バスの運行がない日を区別します。長野からの移動は、経路を作らずにお断りします（[SPEC-agent-tools](docs/specs/SPEC-agent-tools.md)）。",
  "**One API contract** ([SPEC-api-contract](docs/specs/SPEC-api-contract.md)): `/api/health` names the build, `/api/contract` lists the error codes and what may be shown after its day, and the API can read the coming snow format, which it does not write yet.":
    "**API の契約を一つに**（[SPEC-api-contract](docs/specs/SPEC-api-contract.md)）：`/api/health` がビルド名を返し、`/api/contract` がエラーコードと、翌日以降も表示してよい情報を一覧にします。API は次の積雪データ形式を読めますが、まだ書き出しません。",
  "**Share a snow card**: a picture of a resort's or the valley's reported snow, for a post (4:5) or a story (9:16), with the source and time of every number ([SPEC-share-cards](docs/specs/SPEC-share-cards.md)).":
    "**積雪カードを共有**：スキー場または白馬バレー全体の発表積雪を、投稿（4:5）やストーリー（9:16）用の画像にします。すべての数字に出典と時刻が付きます（[SPEC-share-cards](docs/specs/SPEC-share-cards.md)）。",
  "**A link to a resort shows its snow card** in LINE, Instagram, Threads and X. Any other link shows the valley's.":
    "**スキー場へのリンクに積雪カードを表示**：LINE、Instagram、Threads、X が対象です。ほかのリンクには白馬バレー全体のカードが出ます。",
  "**The morning brief** at `/today`: all ten resorts by the new snow they reported today, with the day's Powder Pick on top. No pick until half of them have reported.":
    "**今朝のまとめ** `/today`：全 10 スキー場を今日発表された新雪の順に並べ、一番上にその日のパウダーピックを表示します。半数が発表するまでピックは出ません。",
  "**This changelog in the app**: at `/changelog`, in English and Japanese, linked from the foot of the layers panel.":
    "**更新履歴をアプリ内に掲載**：`/changelog` で、英語と日本語で読めます。地図レイヤーのパネルの下部から開けます。",
  '**The MCP tools keep reports and estimates apart**: every snow figure has its value, source, times and whether it is reported or a model\'s. An estimate appears only where a report is missing, in a field of its own. `search_place` takes `near`, so "closest to my hotel" starts from the hotel ([SPEC-agent-tools](docs/specs/SPEC-agent-tools.md)).':
    "**MCP ツールが発表値と推定値を分けて返します**：積雪の数字ごとに、値、出典、時刻と、発表値かモデル推定かを示します。推定値は発表がない場合にだけ、専用の項目に入ります。`search_place` に `near` を追加し、「ホテルに一番近い」はホテルから探します（[SPEC-agent-tools](docs/specs/SPEC-agent-tools.md)）。",
  '**`/today` says which resorts are closed**, never makes one the Powder Pick, and marks reports over 90 minutes old. Report times now read "Updated", as resorts revise their numbers during the day.':
    "**`/today` にクローズ中のスキー場を表示**：クローズ中のスキー場はパウダーピックに選ばず、90 分を過ぎた発表には印を付けます。スキー場は日中に数字を改めるため、発表時刻の表記を「更新」にしました。",
  "**No made-up routes from outside the valley.** From Nagano Station the app used to route from the edge of the map; now it says there is no route.":
    "**エリア外からの架空の経路を廃止。** 長野駅からの経路は、これまで地図の端から計算していました。今は経路がないと表示します。",
  "**Nearest means the shortest walk.** Place search used to order by the straight line, which ignores the river and the few bridges.":
    "**「一番近い」は歩く距離が最短の場所です。** 場所の検索はこれまで直線距離の順で、川と数少ない橋を考慮していませんでした。",
  "**No bus times on a day without a published timetable.** The bus search used to show last season's times as \"Expected\". It now says there is no service and names the nearest service day. After the last bus the API names the next day's first one.":
    "**時刻表が公開されていない日は、バスの時刻を表示しません。** これまでは昨シーズンの時刻を「予想」として表示していました。今は運行がないことと、最も近い運行日を伝えます。最終バスの後は、API が翌日の始発を返します。",
  "**Resorts rank by what they report.** A resort that hasn't reported its new snow or depth no longer gets a place from a model's estimate: it comes after the others, unranked. The API's `fresh_snow` sort, which mixed in a forecast, is removed.":
    "**スキー場の順位は発表値で決まります。** 新雪や積雪をまだ発表していないスキー場に、モデル推定で順位を付けることをやめました。順位なしで後ろに並びます。予報が混ざっていた API の並び順 `fresh_snow` は削除しました。",
  '**Search finds a resort before its name is finished**, and by its short Japanese name. "gory", "hap", "八方" and "五竜" used to give bus stops and lodges, some without the resort at all.':
    "**スキー場名の入力途中でも、日本語の短い名前でも見つかります。** これまで「gory」「hap」「八方」「五竜」ではバス停や宿ばかりが並び、スキー場が出ないこともありました。",
  "**A resort's pin on its parchment map** no longer starts under the zoom buttons on a phone.":
    "**羊皮紙の地図のスキー場の印**が、スマートフォンで拡大ボタンの下に隠れて始まることがなくなりました。",
  '**A span of report times past midnight says both days**: "28 Dec 06:59–29 Dec 02:09", not "28 Dec 06:59–02:09".':
    "**日付をまたぐ発表時刻には両方の日付が付きます。** 「12/28 06:59–12/29 02:09」のように表示します。",
  '**A bus hours away counts down in hours**: "3 h 59 min", not "in 239 min".':
    "**数時間後のバスは時間単位で表示します。** 「あと239分」ではなく「3時間59分」です。",
  "**English left over in Japanese**: the map's looks, credits and button names, the dates on `/today`, the meeting line and the error page are now in Japanese too.":
    "**日本語表示に残っていた英語を修正**：地図の見た目、出典、ボタンの名前、`/today` の日付、待ち合わせの表示、エラー画面も日本語になりました。",
  "Fix round from physical tests": "実地テストを受けた修正",
  '**New snow is what the resort reports** ([#261](https://github.com/r03922123/jp_ski_map/pull/261)). The model\'s figure stands in only when there is no report, muted and marked "est.". A resort has one report time on its map label, in the lists and on its card. Lifts running and lifts in the catalogue no longer share a label.':
    "**新雪はスキー場の発表値です**（[#261](https://github.com/r03922123/jp_ski_map/pull/261)）。発表がない場合にだけモデルの値を薄い色で「推定」と付けて表示します。スキー場の発表時刻は、地図のラベル、一覧、カードで同じになりました。運行中のリフト数と全リフト数に、同じ名前を使わなくなりました。",
  '**Back to the whole valley** ([#263](https://github.com/r03922123/jp_ski_map/pull/263)): the Table button and "Remove destination" fly back to it.':
    "**谷全体へ戻る**（[#263](https://github.com/r03922123/jp_ski_map/pull/263)）：「立体」ボタンと「目的地を削除」で、谷全体の表示に戻ります。",
  '**A start for every trip** ([#263](https://github.com/r03922123/jp_ski_map/pull/263)): any place or resort card can set My hotel, and without one "Use my location" is offered under the empty box.':
    "**どの経路にも出発地を**（[#263](https://github.com/r03922123/jp_ski_map/pull/263)）：場所やスキー場のカードから宿泊先を設定できます。未設定なら、空の入力欄の下に「現在地を使用」が出ます。",
  '**Place search** ([#264](https://github.com/r03922123/jp_ski_map/pull/264)): "coffee near Happo" lists only cafés, nearest first. The search box shows the start of a long text.':
    "**場所の検索**（[#264](https://github.com/r03922123/jp_ski_map/pull/264)）：「coffee near Happo」はカフェだけを近い順に表示します。長い文字列は先頭から見えます。",
  '**Loading** ([#265](https://github.com/r03922123/jp_ski_map/pull/265)): resort labels appear with the terrain under them and with their numbers. A value on its way is a grey bar; "—" means nobody reports it.':
    "**読み込み中の表示**（[#265](https://github.com/r03922123/jp_ski_map/pull/265)）：スキー場のラベルは、地形と数字がそろってから出ます。読み込み中の値は灰色の棒で、「—」はどこも発表していないという意味です。",
  "**Clipping** ([#265](https://github.com/r03922123/jp_ski_map/pull/265)): on the flat map Jigatake's label stands clear of the credits, and the language buttons stay in sight with the layers menu open.":
    "**表示の切れを修正**（[#265](https://github.com/r03922123/jp_ski_map/pull/265)）：平面の地図で爺ガ岳のラベルが出典に重ならず、レイヤーのメニューを開いても言語ボタンが見えます。",
  "**Hotels in the village first**: with the whole valley on a laptop's flat map, a search ranks from Hakuba village again, not from the map's middle.":
    "**村内のホテルを優先**：ノートパソコンの平面の地図で谷全体を表示しているとき、検索は再び地図の中央ではなく白馬村を基準に並べます。",
  '**"ホテル" lists the nearest hotels**: the live site\'s search engine ignored where the map looks, so a hotel 1.9 km away came first. Hotels now come before the bus stops named after them.':
    "**「ホテル」で近いホテルを表示**：本番サイトの検索エンジンが地図の表示位置を無視し、1.9 km 離れたホテルが先頭に出ていました。ホテルは、その名が付いたバス停より先に並びます。",
  "**Typing the next place**: the name of the place picked before no longer replaces it.":
    "**次の場所の入力**：前に選んだ場所の名前が、入力中の文字を置き換えることはなくなりました。",
  '**A search that failed says so**: when the map service behind "coffee near Happo" is slow or down, the box says that search is unavailable. It said "No matches found".':
    "**検索の失敗を伝えます**：「coffee near Happo」などに使う地図サービスが遅い、または止まっているときは、検索を利用できないと表示します。これまでは「一致する場所がありません」と表示していました。",
  "**Loading, with saved places**: a saved place's star no longer stands on the loading text.":
    "**保存した場所がある場合の読み込み**：保存した場所の星が、読み込み中の文字に重ならなくなりました。",
  "**The map layers open as a sheet on a phone** ([#266](https://github.com/r03922123/jp_ski_map/pull/266)), with the model in view above it. Close and the language stay on its foot, and the button counts the layers that are on.":
    "**スマートフォンでは地図レイヤーが下から開きます**（[#266](https://github.com/r03922123/jp_ski_map/pull/266)）。上に立体模型が見えたままです。「閉じる」と言語は下部に固定し、ボタンには表示中のレイヤー数が出ます。",
  "**The e2e suite runs in CI** on every pull request, and a deploy waits for it ([SPEC-e2e-ci](docs/specs/SPEC-e2e-ci.md)).":
    "**e2e テストを CI で実行**：すべてのプルリクエストで実行し、デプロイはその結果を待ちます（[SPEC-e2e-ci](docs/specs/SPEC-e2e-ci.md)）。",
  "[DATA-LICENSES.md](DATA-LICENSES.md) names hakubavalley.com, Weathernews and SURF&SNOW and what each is used for.":
    "[DATA-LICENSES.md](DATA-LICENSES.md) に hakubavalley.com、ウェザーニュース、SURF&SNOW と、それぞれの用途を記載しました。",
  "The 3D table comes first": "立体模型を最初の画面に",
  "**The valley this hour on the table** ([#254](https://github.com/r03922123/jp_ski_map/pull/254)): the sun where it stands, this hour's snow and wind, and one line of numbers that open their source.":
    "**この1時間の谷を立体模型に**（[#254](https://github.com/r03922123/jp_ski_map/pull/254)）：今の太陽の位置、この1時間の雪と風、そして出典を開ける 1 行の数字を表示します。",
  "**The table as a hologram of the valley's data** ([#255](https://github.com/r03922123/jp_ski_map/pull/255)): scan lines, a compass ring, the sun's path, and a column for each reported depth.":
    "**谷のデータをホログラムのように**（[#255](https://github.com/r03922123/jp_ski_map/pull/255)）：走査線、方位の輪、太陽の軌道と、発表された積雪ごとの柱を加えました。",
  '**The site opens on the 3D table alone** ([#256](https://github.com/r03922123/jp_ski_map/pull/256)), with a "Search · Today" panel when asked for. The table fills every shape of window, phones on their side included ([#257](https://github.com/r03922123/jp_ski_map/pull/257)).':
    "**サイトは立体模型だけで開きます**（[#256](https://github.com/r03922123/jp_ski_map/pull/256)）。必要なときに「検索・今日」のパネルを開けます。横向きのスマートフォンを含め、どの形の画面でも模型が全体に広がります（[#257](https://github.com/r03922123/jp_ski_map/pull/257)）。",
  "**More map on a phone** ([#253](https://github.com/r03922123/jp_ski_map/pull/253)): the map's buttons are one strip, and the categories fold into search.":
    "**スマートフォンで地図を広く**（[#253](https://github.com/r03922123/jp_ski_map/pull/253)）：地図のボタンを一列にまとめ、カテゴリーは検索の中に収めました。",
  "**The resort card leads with the depth its map label shows** ([#252](https://github.com/r03922123/jp_ski_map/pull/252)).":
    "**スキー場カードの先頭は、地図のラベルと同じ積雪です**（[#252](https://github.com/r03922123/jp_ski_map/pull/252)）。",
  "**One set of rules for every coding agent** ([#258](https://github.com/r03922123/jp_ski_map/pull/258)): `AGENTS.md`, which `CLAUDE.md` imports.":
    "**すべてのコーディングエージェントに同じ規則を**（[#258](https://github.com/r03922123/jp_ski_map/pull/258)）：`AGENTS.md` にまとめ、`CLAUDE.md` はそれを読み込みます。",
  "A tap opens the resort whose label is under it ([#251](https://github.com/r03922123/jp_ski_map/pull/251)), and the run or lift nearest to it, or asks which one ([#259](https://github.com/r03922123/jp_ski_map/pull/259)).":
    "タップすると、その位置にラベルがあるスキー場が開きます（[#251](https://github.com/r03922123/jp_ski_map/pull/251)）。コースやリフトは一番近いものが開くか、どれかを尋ねます（[#259](https://github.com/r03922123/jp_ski_map/pull/259)）。",
  "A device judged too slow for the table gets another try after one day, not seven ([#260](https://github.com/r03922123/jp_ski_map/pull/260)).":
    "立体模型には遅すぎると判定された端末は、7 日後ではなく 1 日後にもう一度試します（[#260](https://github.com/r03922123/jp_ski_map/pull/260)）。",
  "The terrain is saved for offline only when its PMTiles file is whole. Devices that hold a cut-off file repair themselves ([#249](https://github.com/r03922123/jp_ski_map/pull/249)).":
    "地形は、PMTiles ファイルが完全な場合にだけオフライン用に保存します。途中で切れたファイルを持つ端末は自動で修復されます（[#249](https://github.com/r03922123/jp_ski_map/pull/249)）。",
  "Updated `transformers` to 5.25.0 ([#242](https://github.com/r03922123/jp_ski_map/pull/242), [#248](https://github.com/r03922123/jp_ski_map/pull/248)) and `postcss-selector-parser` to 7.2.1 ([#250](https://github.com/r03922123/jp_ski_map/pull/250)).":
    "`transformers` を 5.25.0（[#242](https://github.com/r03922123/jp_ski_map/pull/242)、[#248](https://github.com/r03922123/jp_ski_map/pull/248)）に、`postcss-selector-parser` を 7.2.1（[#250](https://github.com/r03922123/jp_ski_map/pull/250)）に更新しました。",
  "Reported snow first, and the Hakuba table":
    "発表積雪を優先、そして白馬の立体模型",
  "**Phase 3, the Hakuba table** ([#246](https://github.com/r03922123/jp_ski_map/pull/246)): the valley as one 3D terrain model from Copernicus GLO-30, with projections of snow, lifts, shuttles and sunlight. The valley, then a resort's region, then the flat map once a route is asked for.":
    "**フェーズ 3、白馬の立体模型**（[#246](https://github.com/r03922123/jp_ski_map/pull/246)）：Copernicus GLO-30 から作った谷全体の 3D 地形に、雪、リフト、シャトル、日当たりを投影します。谷全体、スキー場の周辺、そして経路を調べると平面の地図へと移ります。",
  "**Light and atmosphere on the table** ([#247](https://github.com/r03922123/jp_ski_map/pull/247)): mountain shadows, haze, and a lamp that follows the pointer.":
    "**立体模型の光と空気感**（[#247](https://github.com/r03922123/jp_ski_map/pull/247)）：山の影、かすみ、ポインターを追う明かりを加えました。",
  "**Phase 2, slopes-style data** ([#245](https://github.com/r03922123/jp_ski_map/pull/245)): an elevation profile and ski-day strip, lift counts and snow surface, our own winter map style, and resort cards that lead with the snow":
    "**フェーズ 2、slopes 風のデータ表示**（[#245](https://github.com/r03922123/jp_ski_map/pull/245)）：標高の断面図とスキー日の予報、リフト数と雪質、独自の冬の地図、雪の情報を先頭に置くスキー場カードを加えました。",
  "Snow depth is what a resort reports, ahead of the model ([#243](https://github.com/r03922123/jp_ski_map/pull/243)).":
    "積雪は、モデルよりスキー場の発表を優先します（[#243](https://github.com/r03922123/jp_ski_map/pull/243)）。",
  "Six defects found in production after that release ([#244](https://github.com/r03922123/jp_ski_map/pull/244)).":
    "このリリースの後に本番で見つかった 6 件の不具合を修正しました（[#244](https://github.com/r03922123/jp_ski_map/pull/244)）。",
  "Hakuba trip planner enters Maintenance Mode":
    "白馬の旅程プランナーがメンテナンスモードへ",
  "Multilingual place lookup with Meilisearch on Cloud Run, BGE-M3 on Workers AI and a lexical fallback. [Frozen comparison](docs/EXPERIMENT_SUMMARY.md).":
    "多言語の場所検索：Cloud Run 上の Meilisearch、Workers AI の BGE-M3 と、語句一致による予備の検索を使います。[比較結果（固定版）](docs/EXPERIMENT_SUMMARY.md)。",
  "Colour-coded shuttle routes and stop cards with service dates, boarding rules and source attribution. The GTFS feed covers all 374 trips with estimates marked.":
    "シャトルの路線を色分けし、バス停カードに運行日、乗車の決まり、出典を表示します。GTFS フィードは全 374 便を収録し、推定時刻には印を付けています。",
  "Stop and line lookups in MCP. The seven tools share the trip planner's API.":
    "MCP でバス停と路線を調べられます。7 つのツールは旅程プランナーと同じ API を使います。",
  "MLflow now decides the agent report and the offline regression gate. Tool precision counts repeated calls. A table-time scorer rejects unsupported departures. MLflow instrumentation replaces Langfuse. Production collection remains disabled.":
    "エージェントの評価レポートとオフラインの回帰判定に MLflow を使います。ツールの適合率は、繰り返しの呼び出しも数えます。時刻表の採点は、根拠のない発車時刻を不合格にします。計測は Langfuse から MLflow に替えました。本番での収集は無効のままです。",
  "[Acceptance and maintenance](docs/HANDOFF.md) replace the active development plan.":
    "進行中の開発計画に代えて、[受け入れと保守](docs/HANDOFF.md)の文書を置きました。",
  "Updated dependency overrides for three alerts. Evaluation subprocesses drop legacy tracking credentials and remote evaluation exports require explicit opt-in.":
    "3 件の警告に対応して依存関係の上書きを更新しました。評価用の子プロセスは古い追跡用の認証情報を引き継がず、評価結果の外部送信には明示的な許可が必要です。",
  "The shuttle watch distinguishes unreadable pages from changed timetables. The current unversioned page requires manual review before hash checks resume.":
    "シャトル時刻表の監視が、読めないページと変更された時刻表を区別します。版の表示がない現在のページは、ハッシュによる確認を再開する前に人による確認が必要です。",
  "2026–27 Shuttle Season & 2-VLM Timetable Pipeline":
    "2026–27 シーズンのシャトルと、2 つの VLM による時刻表の読み取り",
  "**Complete 2026–27 shuttle timetables & Valhalla estimates** ([#184](https://github.com/r03922123/jp_ski_map/pull/184), [#186](https://github.com/r03922123/jp_ski_map/pull/186)):":
    "**2026–27 シーズンの全シャトル時刻表と Valhalla による推定**（[#184](https://github.com/r03922123/jp_ski_map/pull/184)、[#186](https://github.com/r03922123/jp_ski_map/pull/186)）：",
  "Transcribed and validated all 37 active routes from `26-27-New-Timetable_v2.pdf` across Lines `E`, `F`, `G`, `H`, `I`, `L`, `N`, `O`, `R`, `T`, `V` (including `V2` early/peak/late/spring seasonal variants), `Konayuki` night shuttle, and `Gurutto` (`Line-GO`), intentionally excluding `Line-HAS`.":
    "`26-27-New-Timetable_v2.pdf` から、運行する全 37 路線を書き起こして検証しました。対象は `E`、`F`、`G`、`H`、`I`、`L`、`N`、`O`、`R`、`T`、`V` の各ライン（`V2` の初期・ピーク・後期・春の時期別を含む）、ナイトシャトル `Konayuki`、`Gurutto`（`Line-GO`）です。`Line-HAS` は意図的に除きました。",
  "Generated deterministic Valhalla monotonic road-time offset artifacts in `data/bus/estimates/2026-27/` for all `blankTimesAreServed` routes (`G1`–`G9`, `F1`–`F6`, `E4`, `I2`, `N1`).":
    "`blankTimesAreServed` の全路線（`G1`–`G9`、`F1`–`F6`、`E4`、`I2`、`N1`）について、Valhalla の道路所要時間から、常に同じ結果になり時刻が逆戻りしない推定データを `data/bus/estimates/2026-27/` に作りました。",
  "**2026–27 hotel bus stops & open-licence provenance** ([#184](https://github.com/r03922123/jp_ski_map/pull/184)):":
    "**2026–27 シーズンのホテルのバス停と、オープンライセンスの出典**（[#184](https://github.com/r03922123/jp_ski_map/pull/184)）：",
  "Added `Hakuba Amber Resort by Jade Villa` and `Jade Chalet` with Overture Maps Places (`CDLA-Permissive-2.0`) coordinates, and registered `High Village Hakuba` and `Rakuten STAY VILLA Hakuba` as `not located yet` per [ADR-0004](docs/adr/0004-open-coordinate-sources.md) and [DATA-LICENSES.md](DATA-LICENSES.md).":
    "`Hakuba Amber Resort by Jade Villa` と `Jade Chalet` を Overture Maps Places（`CDLA-Permissive-2.0`）の座標で追加しました。`High Village Hakuba` と `Rakuten STAY VILLA Hakuba` は [ADR-0004](docs/adr/0004-open-coordinate-sources.md) と [DATA-LICENSES.md](DATA-LICENSES.md) に従い、`not located yet`（位置未確認）として登録しました。",
  "Updated 2026–27 stop aliases (`Traumerei`, `Hotel La Vigne Hakuba`, `Omachi Onsenkyo Ent.(Cafe Hinoki)`, `JR Hakuba Sta.`, `JR Kamishiro Sta.`, `JR Minami Otari Sta.`, etc.).":
    "2026–27 シーズンのバス停の別名を更新しました（`Traumerei`、`Hotel La Vigne Hakuba`、`Omachi Onsenkyo Ent.(Cafe Hinoki)`、`JR Hakuba Sta.`、`JR Kamishiro Sta.`、`JR Minami Otari Sta.` など）。",
  "**Local 2-VLM consensus & Valhalla timetable pipeline** ([#183](https://github.com/r03922123/jp_ski_map/pull/183)):":
    "**手元の 2 つの VLM の一致と Valhalla による時刻表の処理**（[#183](https://github.com/r03922123/jp_ski_map/pull/183)）：",
  "Added vector-text-aware PyMuPDF route cropping (`ml/timetable_vlm/src/timetable_vlm/pdf_crop.py`) with dynamic bottom-bound detection (`G9`, markerless `KN`) and `Line-HAS` exclusion.":
    "文字データを利用する PyMuPDF の路線切り出し（`ml/timetable_vlm/src/timetable_vlm/pdf_crop.py`）を追加しました。下端を自動で検出し（`G9`、目印のない `KN`）、`Line-HAS` を除きます。",
  "Added sequential MLX extraction (`PaddleOCR-VL-4bit` + `Qwen3-VL-4B-Instruct-4bit`, optional `Qwen3-VL-8B` tiebreaker), tri-state canonical IR (`HH:MM`, blank served vs explicit `-` skip), `validate_bus` consensus gating, and self-contained HTML diff/estimation reports.":
    "MLX による順次の読み取り（`PaddleOCR-VL-4bit` と `Qwen3-VL-4B-Instruct-4bit`、必要なら判定用に `Qwen3-VL-8B`）、3 状態の中間形式（`HH:MM`、空欄でも停車、`-` は通過）、`validate_bus` による一致の確認、単体で開ける HTML の差分・推定レポートを追加しました。",
  "Registered the `timetables` stage (`--offline` replay support) in `pipeline/` and documented it in [SPEC-pipeline.md](docs/specs/SPEC-pipeline.md) and [SPEC-bus-schedules.md](docs/specs/SPEC-bus-schedules.md).":
    "`pipeline/` に `timetables` の工程を登録し（`--offline` で再実行可）、[SPEC-pipeline.md](docs/specs/SPEC-pipeline.md) と [SPEC-bus-schedules.md](docs/specs/SPEC-bus-schedules.md) に記載しました。",
  '**Source manifest**: Updated `data/bus/sources.json` to `"season": "2026-27"` pointing to `26-27-New-Timetable_v2.pdf` and `26-27-New-Route-Map_v2.pdf`, with explicit `"season": "2025-26"` tags on legacy assets ([#186](https://github.com/r03922123/jp_ski_map/pull/186)).':
    '**出典の一覧**：`data/bus/sources.json` を `"season": "2026-27"` に更新し、`26-27-New-Timetable_v2.pdf` と `26-27-New-Route-Map_v2.pdf` を参照します。以前の資料には `"season": "2025-26"` を明記しました（[#186](https://github.com/r03922123/jp_ski_map/pull/186)）。',
  "**Source scraper**: Widened `_NEW_SEASON` regex in `services/api/src/hakuba_api/bus/check_sources.py` to match `_v2.pdf` operator uploads ([#183](https://github.com/r03922123/jp_ski_map/pull/183)).":
    "**出典の取得**：`services/api/src/hakuba_api/bus/check_sources.py` の正規表現 `_NEW_SEASON` を広げ、運行会社の `_v2.pdf` にも対応しました（[#183](https://github.com/r03922123/jp_ski_map/pull/183)）。",
  "**Security**: Updated `cross-spawn` to `7.1.2` in `apps/web` ([#185](https://github.com/r03922123/jp_ski_map/pull/185)).":
    "**セキュリティ**：`apps/web` の `cross-spawn` を `7.1.2` に更新しました（[#185](https://github.com/r03922123/jp_ski_map/pull/185)）。",
  "Bus Journey UX & Route Links": "バスの行程表示と路線リンク",
  "**Route numbers & official timetable links**: Displayed the shuttle route code on bus options and linked each option directly to the official timetable PDF/image from its matching season ([#182](https://github.com/r03922123/jp_ski_map/pull/182)).":
    "**路線番号と公式時刻表へのリンク**：バスの候補にシャトルの路線番号を表示し、該当シーズンの公式時刻表（PDF・画像）へ直接リンクしました（[#182](https://github.com/r03922123/jp_ski_map/pull/182)）。",
  "**Bus sorting & total duration**: Added arrival-time vs. walk-time sorting in the bus panel and displayed combined walk + bus travel time while keeping untimed trips in departure order ([#181](https://github.com/r03922123/jp_ski_map/pull/181)).":
    "**バスの並び替えと合計時間**：到着が早い順と徒歩が短い順を選べるようにし、徒歩とバスの合計時間を表示します。時刻のない便は発車順のままです（[#181](https://github.com/r03922123/jp_ski_map/pull/181)）。",
  "Web Architecture Cleanup & CI Hardening": "Web の構成の整理と CI の強化",
  "**CI runtime**: Migrated GitHub Actions `pyvalhalla` job to `setup-uv` v7 and Node 24 actions ([#173](https://github.com/r03922123/jp_ski_map/pull/173)).":
    "**CI の実行環境**：GitHub Actions の `pyvalhalla` ジョブを `setup-uv` v7 と Node 24 のアクションに移しました（[#173](https://github.com/r03922123/jp_ski_map/pull/173)）。",
  "**Frontend state & map shell refactoring**: Consolidated map card handling ([#180](https://github.com/r03922123/jp_ski_map/pull/180)), trip destination state ([#179](https://github.com/r03922123/jp_ski_map/pull/179)), map camera controls ([#178](https://github.com/r03922123/jp_ski_map/pull/178)), and trip reducer ([#177](https://github.com/r03922123/jp_ski_map/pull/177)); removed unused crowd-v2 code ([#176](https://github.com/r03922123/jp_ski_map/pull/176)).":
    "**画面の状態と地図の構成の整理**：地図カードの処理（[#180](https://github.com/r03922123/jp_ski_map/pull/180)）、目的地の状態（[#179](https://github.com/r03922123/jp_ski_map/pull/179)）、地図のカメラ操作（[#178](https://github.com/r03922123/jp_ski_map/pull/178)）、旅程の状態管理（[#177](https://github.com/r03922123/jp_ski_map/pull/177)）をまとめ、使われていない crowd-v2 のコードを削除しました（[#176](https://github.com/r03922123/jp_ski_map/pull/176)）。",
  "**Docs**: Updated [SPEC-agent-tools.md](docs/specs/SPEC-agent-tools.md) for drive/MCP tool behaviour ([#174](https://github.com/r03922123/jp_ski_map/pull/174)).":
    "**ドキュメント**：自動車経路と MCP ツールの動作について [SPEC-agent-tools.md](docs/specs/SPEC-agent-tools.md) を更新しました（[#174](https://github.com/r03922123/jp_ski_map/pull/174)）。",
  "**Coming snow on the 3D table**: the snow layer now has the next ski days beside the past 24 hours. Each resort shows the lowest and highest forecast, and the three with the most are one tap away.":
    "**3D テーブルにこれからの雪**：新雪の表示で、過去 24 時間のほかに、これからのスキー日を選べます。各スキー場に予報の最小と最大を示し、最も多い 3 か所はワンタップで開けます。",
  "**Buses on the parchment map**: a dot for each bus where the timetable puts it now, with its line's name from closer up. It is not GPS.":
    "**羊皮紙の地図にバス**：時刻表から見て今いるはずの場所に、各バスを点で示します。拡大すると路線名も出ます。GPS ではありません。",
  "**The next bus is on the screen when a trip opens** on a phone: the options are now one row that swipes sideways.":
    "**移動を開くと次のバスがすぐ見えます**：スマートフォンでは、オプションが横にスワイプできる 1 行になりました。",
  "**Change layers on the 3D table with one tap**, without closing the one that is open.":
    "**3D テーブルの表示をワンタップで切り替え**：開いている表示を閉じる必要がなくなりました。",
  "**Eleven ski resorts on a border** are in the prefecture of their address. Karuizawa Prince was in Gunma and Mizuho Highland in Hiroshima.":
    "**県境にある11のスキー場**の都道府県を住所に合わせました。軽井沢プリンスホテルは群馬県、瑞穂ハイランドは広島県になっていました。",
  "**The parchment map says what its numbers are**, and its zoom buttons no longer lie under a resort's card.":
    "**羊皮紙の地図に数字の説明**：拡大・縮小ボタンも、スキー場のカードに隠れなくなりました。",
};
