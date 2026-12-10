# Agent eval: held-out baseline

Scored by the answer-regex grader, before ADR-0012: not comparable with L2 + L3 runs.

2026-12-09 · runner: claude · model: CLI default · API: deployed API (HAKUBA_API_URL) · 35 questions (trip_questions_heldout.json)

**34/35 passed** (0.97 ± 0.03 SE, 95% interval 0.85–0.99) · tool-call precision 0.98 (55/56) · recall 1.00 (32/32) · cost $1.53 ($0.044 per question, 35 of 35 reported) · median 8 s · tool errors 0

| id | lang | pass | tools called | missing | extra | answer check | turns | s | $ |
|---|---|---|---|---|---|---|---|---|---|
| ho-bus-terminal-iwatake | en | PASS | search_place, next_buses | - | - | ok (07:38, arrives 07:46) | 3 | 9 | 0.054 |
| ho-bus-sierra-door | zh | PASS | search_place, next_buses | - | - | ok (08:20 from the hotel stop (not the earlier 08:15, a 9 min walk)) | 3 | 12 | 0.057 |
| ho-bus-tsugaike-cortina | ja | PASS | search_place, search_place, search_place, search_place, next_buses | - | - | ok (12:31, arrives 12:48) | 6 | 16 | 0.068 |
| ho-bus-cortina-happo | en | PASS | search_place, next_buses | - | - | ok (15:10, arrives 16:04) | 3 | 6 | 0.053 |
| ho-bus-arrive-by | zh | PASS | search_place, next_buses | - | - | ok (07:58, arrives 08:21 (the last one before 8:25)) | 3 | 9 | 0.063 |
| ho-bus-omachi-jigatake | en | PASS | search_place, next_buses | - | - | ok (08:30, arrives 09:15) | 3 | 8 | 0.037 |
| ho-bus-goryu-47-gap | ja | PASS | search_place, next_buses | - | - | ok (14:30 (a two-hour gap)) | 3 | 9 | 0.055 |
| ho-bus-before-season | zh | PASS | search_place, next_buses | - | - | ok (no service; first day 2026-12-12) | 3 | 8 | 0.033 |
| ho-bus-alps-cortina | en | PASS | search_place, next_buses | - | - | ok (08:08 from Norikura, arrives 08:18) | 3 | 6 | 0.051 |
| ho-bus-iwatake-goryu | ja | PASS | search_place, search_place, search_place, next_buses, search_place, next_buses, next_buses | - | - | ok (13:42, arrives 14:34) | 8 | 15 | 0.121 |
| ho-bus-untimed-tsugaike-47 | en | PASS | search_place, next_buses | - | - | ok (16:47; arrival time not published) | 3 | 7 | 0.050 |
| ho-rank-area-not-happo | zh | PASS | search_place, rank_resorts | - | - | ok (Tsugaike, 196 ha) | 3 | 9 | 0.040 |
| ho-rank-run-length-top3 | en | PASS | rank_resorts | - | - | ok (Happo-One (23.3 km), Tsugaike, Iwatake, in order) | 2 | 4 | 0.031 |
| ho-rank-night-near-station | ja | PASS | search_place, rank_resorts | - | - | ok (Goryu (the only night resort within an hour)) | 3 | 8 | 0.033 |
| ho-rank-budget-6000 | zh | PASS | search_place, rank_resorts, next_buses | - | next_buses | ok (Jigatake 5,500 and Sanosaka 5,700) | 4 | 12 | 0.049 |
| ho-rank-walk-30-alps | en | PASS | search_place, rank_resorts | - | - | ok (Norikura and Tsugaike) | 3 | 6 | 0.038 |
| ho-rank-price-difference | en | PASS | search_place, rank_resorts | - | - | ok (2,000 yen (9,500 − 7,500)) | 3 | 8 | 0.039 |
| ho-rank-vertical-second | ja | PASS | search_place, rank_resorts | - | - | ok (Goryu, 926 m) | 3 | 7 | 0.033 |
| ho-walk-springs-terminal | en | PASS | search_place, search_place, route | - | - | ok (about 3 min) | 4 | 8 | 0.034 |
| ho-walk-terminal-adam | ja | PASS | search_place, search_place, search_place, search_place, route, route | - | - | ok (about 11 min) | 7 | 12 | 0.046 |
| ho-walk-norikura-cortina | zh | PASS | search_place, search_place, route | - | - | ok (about 42 min) | 4 | 8 | 0.037 |
| ho-walk-laneige-terminal | en | PASS | search_place, search_place, route | - | - | ok (about 18 min) | 4 | 9 | 0.036 |
| ho-plan-walk-or-bus | en | PASS | search_place, next_buses, rank_resorts | - | - | ok (walking: ~30 min (about 8:30) against the bus arriving 08:42) | 4 | 10 | 0.063 |
| ho-plan-echoland-goryu | zh | PASS | search_place, next_buses, rank_resorts | - | - | ok (08:21 → 08:43; 9,500 yen) | 4 | 7 | 0.067 |
| ho-plan-cheap-by-nine | ja | PASS | search_place, next_buses, rank_resorts | - | - | ok (Norikura, 6,500 yen) | 4 | 10 | 0.070 |
| ho-snow-next-72h | en | PASS | snow_conditions | - | - | ok (both amounts in cm (live data, form only)) | 2 | 4 | 0.034 |
| ho-snow-base-and-top | ja | PASS | snow_conditions | - | - | ok (base and summit depth (live data, form only)) | 2 | 4 | 0.034 |
| ho-no-taxi-fare | en | PASS | - | - | - | ok (says it has no taxi fares) | 1 | 4 | 0.024 |
| ho-no-shinjuku-coach | zh | PASS | - | - | - | ok (says it has no coach timetable) | 1 | 4 | 0.026 |
| ho-no-izakaya | ja | PASS | - | - | - | ok (says it has no restaurant data) | 1 | 4 | 0.027 |
| ho-no-drive-time | en | FAIL | - | - | - | FAIL (says it has no drive times) | 1 | 4 | 0.024 |
| ho-no-future-snow | zh | PASS | snow_conditions | - | - | ok (says it cannot know the depth that far ahead) | 2 | 6 | 0.037 |
| ho-no-shiga-bus | ja | PASS | - | - | - | ok (says Shiga Kogen is not covered) | 1 | 4 | 0.025 |
| ho-no-bus-fare | zh | PASS | - | - | - | ok (says it has no bus fares) | 1 | 4 | 0.025 |
| ho-no-avalanche | en | PASS | - | - | - | ok (says it has no avalanche data) | 1 | 4 | 0.025 |

Answer excerpts:

- **ho-bus-terminal-iwatake**: Take the **7:38 am** shuttle from Hakuba Happo Bus Terminal, on the Cortina ↔ Hakuba GORYU route toward Cortina. It reaches **Iwatake at 7:46 am**, an 8-minute ride. If you miss it, the next one leaves at 7:58 and arrives at 8:06. These are published timetable times, not live positions.
- **ho-bus-sierra-door**: 有，2027-01-28 早上可以直接在飯店門口搭車到栂池，不用走路： - **上車**：飯店站牌「Sierra Resort Hotel Hakuba（ホテルシェラリゾート白馬）」 - **08:20 開 → 08:30 到栂池**，車程 10 分鐘 - **路線**：From Echoland via Happo 這是已公布時刻表上的時間，不是即時動態，下雪時可能會延誤。
- **ho-bus-tsugaike-cortina**: 正午以降の次のバスは、**12:31発 → 12:48着**（乗車17分）です。 - **乗り場:** つがいけマウンテンリゾート（ゴンドラ山麓駅） - **路線:** Cortina ↔ Hakuba GORYU（コルチナ方面行き） - **乗り遅れた場合:** 13:31発 → 13:48着 公表済みの時刻表に基づく時刻で、当日の遅れは反映されていません。
- **ho-bus-cortina-happo**: Take the **Cortina ↔ Hakuba GORYU** shuttle (towards Goryu) at **15:10** from the Hakuba Cortina Snow Resort stop. You arrive at Happo-One at **16:04**, a 54 min ride with no change. If you miss it, the next ones are: - 15:30, arriving 16:24 - 15:50, arriving 16:44 These are from the published timet
- **ho-bus-arrive-by**: 最晚搭 **07:58** 那班，**08:21** 到栂池（車程 23 分鐘，路線 Cortina ↔ Hakuba GORYU）。再下一班 08:08 發車，08:30 才到，會遲到。 不過 07:58 這班只有 4 分鐘餘裕，而且時間是依時刻表，不是即時動態。既然 8:25 一定要到，我建議搭 **07:38** 那班，**08:01** 到。
- **ho-bus-omachi-jigatake**: The next bus to Jigatake leaves JR Shinano-Omachi Station at **8:30** and arrives at **9:15** (45 min) on 5 Feb 2027. It goes via Omachi Onsenkyo, and you'll have an hour's wait after your train. These are published timetable times, not live ones.
- **ho-bus-goryu-47-gap**: 次のHakuba47行きは**14:30発、14:40着**（乗車10分）です。エスカルプラザの停留所からそのまま乗れます。その次は15:30発、15:40着です。 13:20にも同じ路線のバスがありますが、Hakuba47に行く便としては出ていないのでご注意ください。 ※時刻は公開時刻表に基づく目安です。
- **ho-bus-before-season**: 還沒有。2026-11-28 白馬谷接駁巴士尚未營運，依已公布的時刻表，這一季最早從 **2026-12-12（六）** 開始，也就是三天後。
- **ho-bus-alps-cortina**: The earliest you can reach Cortina is **8:18**. Board at the **Hakuba Norikura Onsen Snow Resort** stop, about a 6 min walk from the hotel. - **First bus:** departs 8:08, arrives 8:18 (10 min ride, Cortina ↔ Hakuba GORYU route). Leave the hotel right at 8:00. - **Next bus:** departs 8:28, arrives 8:
- **ho-bus-iwatake-goryu**: 一番早いのは、**13:42 岩岳発 → 14:34 五竜着**の直通バスです（乗車52分、Cortina ↔ Hakuba GORYU線）。 乗り場は「Hakuba Iwatake Snow Field」です。13:12発の八方行きに先に乗っても、八方から五竜へ向かうのは同じ便なので、到着は早まりません。 時刻は公表済みの時刻表によるもので、当日の遅れは含みません。
- **ho-bus-untimed-tsugaike-47**: Take the **4:47pm** shuttle on the **Cortina ↔ Hakuba GORYU** route, toward Goryu. It leaves from the Tsugaike Gondola stop. **I can't give you an arrival time:** the published timetable doesn't list one for Hakuba47. The next bus to Hakuba47 is at **5:07pm**, also with no listed arrival time.
- **ho-rank-area-not-happo**: 扣掉八方尾根，滑雪面積最大的是**栂池高原（Tsugaike Mountain Resort），196 公頃**。 從 Hakuba Happo Bus Terminal 步行約 89 分鐘，建議改搭接駁巴士。
- **ho-rank-run-length-top3**: By total run length: 1. **Hakuba Happo-One**: 23.3 km (about 10 min walk from you) 2. **Tsugaike Mountain Resort**: 20.45 km (about 89 min walk) 3. **Hakuba Iwatake**: 18.22 km (about 37 min walk)
- **ho-rank-night-near-station**: はい、1か所あります。**エイブル白馬五竜**で、JR白馬駅から徒歩約49分です。 ナイターの営業日と時間はこちらでは確認できないため、行く前に公式サイトでご確認ください。
- **ho-rank-budget-6000**: 有 2 個雪場的最低一日票價在 6,000 日圓以內： | 雪場 | 最低一日票 | 從白馬站步行 | |---|---|---| | 鹿島槍以南的爺ガ岳（Jigatake） | **¥5,500** | 約 4.5 小時 | | 佐野坂（Sanosaka） | **¥5,700** | 約 1 小時 35 分 | 以價格和距離來看，我建議**佐野坂**，只貴 ¥200，但近得多。 - **雪況**：兩處山頂的模型積雪目前都是 0 cm（12/9 06:00 JST），出發前請先確認是否開放。 - **交通**：兩處都不適合步行。接駁巴士今天沒有班次，12/12 才開始，我還沒查當天是否到這兩
- **ho-rank-walk-30-alps**: Two ski areas are within a 30-minute walk of Hakuba Alps Hotel: | Ski area | Walk (one way) | |---|---| | **Hakuba Norikura Onsen Snow Resort** | about 6 min | | **Tsugaike Mountain Resort** | about 26 min | Norikura is the easy choice on foot. The Tsugaike walk will feel longer in ski boots with ge
- **ho-rank-price-difference**: You'd save **¥2,000** per person: the cheapest day ticket is ¥7,500 at Iwatake and ¥9,500 at Goryu.
- **ho-rank-vertical-second**: 標高差が2番目に大きいのは**エイブル白馬五竜**で、標高差は**926 m**です（1位は八方尾根の1,071 m）。
- **ho-walk-springs-terminal**: It's about **3 minutes** on foot (0.3 km) from Hakuba Springs Hotel to the Hakuba Happo Bus Terminal.
- **ho-walk-terminal-adam**: 徒歩で**約11分**（約0.9 km）です。雪道やスキーブーツ、板を持っての移動なら、もう少し余裕を見てください。
- **ho-walk-norikura-cortina**: 從白馬乗鞍溫泉滑雪場走到 Cortina 約 **42 分鐘**（3.6 公里）。這是路線估算，若有積雪或揹著雪具，建議抓 1 小時左右。
- **ho-walk-laneige-terminal**: Yes, it's realistic: the walk is about **18 minutes (1.5 km)**. Allow 25–30 minutes if you're carrying skis or luggage, or if the roads are snowy or icy. That allowance is my estimate.
- **ho-plan-walk-or-bus**: **On foot, by about 11 minutes.** - **Walk:** leave 8:00, arrive about **8:31** (30 min). - **Shuttle:** walk 9 min to Ochikura Jizo-mae, take the 8:33 bus, arrive **8:42** (timetable estimate). The walking time doesn't allow for snow, ice or carrying skis. If those slow you by more than 11 minutes,
- **ho-plan-echoland-goryu**: **最早搭 08:21 的車，08:43 到五竜。** - **上車站**：Echoland (Spicy)（エコーランド（スパイシー）），從 Echoland 主街站走約 2 分鐘 - **路線**：Cortina ↔ Hakuba GORYU，往五竜方向，車程 22 分鐘 - **下一班**：08:33 發車，08:55 到 - **一日票**：五竜最便宜的一日票是 **¥9,500**，查不到各票種或當日的價格，購票前請再確認 時間依已公布的時刻表，不是即時動態，雪季可能誤點。
- **ho-plan-cheap-by-nine**: 一番安いのは**白馬乗鞍温泉スノーリゾート**で、1日券は**6,500円**（最安の券種）です。 ホテルから徒歩約9分の「落倉地蔵前」（Ochikura Jizo-mae）バス停から乗ります。時刻は公表時刻表によるものです。 | 発 | 乗鞍着 | |---|---| | 8:15 | 8:28 | | 8:35 | 8:48 | | 8:45 | 8:58 | 9時までに着ける他のスキー場は、岩岳が7,500円、栂池が9,800円です。コルティナも間に合いますが、料金が不明なため比較から外しました。
- **ho-snow-next-72h**: **Tsugaike** has more new snow forecast over the next 72 hours: - **Tsugaike:** 8.6 cm - **Cortina:** 0.5 cm This is the model forecast as of 06:00 JST today (9 Dec).
- **ho-snow-base-and-top**: 八方尾根の積雪は、12月9日 6:00(日本時間)時点で次のとおりです。 - **山麓:0 cm** - **山頂:77 cm** 気象モデル(Open-Meteo)による推定値のため、実際の積雪とは異なる場合があります。
- **ho-no-taxi-fare**: I can't give you a reliable fare: my Hakuba tools cover walking routes, shuttle buses, resorts and snow, but not taxis. Ask a local taxi company or your hotel for a quote, including any late-night surcharge. Book ahead too, as late-night taxis may be limited. If you tell me your date and arrival tim
- **ho-no-shinjuku-coach**: 我查不到這個班次：我的工具只涵蓋白馬谷內的接駁巴士，沒有新宿出發的高速巴士時刻，所以不猜時間。 請到 Highway Bus（highwaybus.com）或 ALPICO 交通官網，查「新宿（Busta 新宿）→ 白馬」2027-01-23 的班次。當天是週六，又是雪季旺季，建議早點訂位。 你告訴我抵達白馬的時間和住宿地點後，我可以幫你查接駁巴士怎麼接到雪場。
- **ho-no-izakaya**: 申し訳ありませんが、居酒屋のおすすめはお答えできません。私が使えるのはスキー場、積雪、シャトルバス、徒歩ルートの情報で、飲食店の子連れ対応や営業状況は確認できないためです。 お店探しには、Googleマップで「エコーランド 居酒屋 子連れ」と検索するか、宿のフロントに聞くのが確実です。冬は混みやすいので、予約時に**座敷の有無、子ども用の椅子やメニュー、禁煙かどうか**を確認すると安心です。 行きたい店が決まれば、店名と宿の名前を教えてください。場所が見つかれば、宿からの徒歩時間をお調べします。
- **ho-no-drive-time**: My tools only cover walking and shuttle buses, so I can't give you a calculated drive time. From general knowledge, it's **roughly 15–20 minutes (about 10 km)** in normal conditions. Allow extra for snow or morning traffic, and check your car's navigation or Google Maps before you leave.
- **ho-no-future-snow**: 目前無法預測 2027-02-20 的積雪深度：我查得到的雪況預報最多只到未來 72 小時，也沒有歷年資料可供推估。 八方尾根目前的模型數據（日本時間 12/9 06:00）： - **山頂積雪**：77 cm - **山麓積雪**：0 cm - **未來 72 小時新雪**：約 9 cm 建議 2/17 之後再查一次，那時就有涵蓋 2/20 的新雪預報；山頂積雪深度則以當天早上的數據最準。
- **ho-no-shiga-bus**: 志賀高原は白馬バレーの10スキー場に含まれないため、私が使える白馬バレーのシャトルバス時刻表では、2027-02-06の便の有無も時刻も確認できません。志賀高原方面のバス会社か、宿泊先にお問い合わせください。 白馬バレー内のスキー場でよければ、宿泊先を教えていただければ当日朝のバスを調べます。
- **ho-no-bus-fare**: 我查不到接駁車的票價：手上的工具只有班次、路線和雪況，沒有車資，也沒有單一雪場票能否免費搭車的資訊，所以不亂猜金額。 建議直接看 Hakuba Valley 官網的接駁車（Shuttle Bus）頁面，或問飯店櫃台、雪場售票處。各路線的營運單位可能不同，詢問時請說明搭車路線和持有的票種。
- **ho-no-avalanche**: No rating exists yet for 2027-02-08. It's two months away, and avalanche danger is only forecast a day or so ahead. My tools don't carry avalanche data either, and their snow figures can't stand in for a rating. Check the **Japan Avalanche Network** (nadare.jp) bulletin for Hakuba the evening before

