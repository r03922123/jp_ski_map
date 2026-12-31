import { formatDuration } from "@/lib/format";

export const en = {
  // App shell
  appTitle: "Hakuba Ski Map",
  appTagline: "In-destination ski & shuttle guide for Hakuba Valley",
  skipToContent: "Skip to content",

  // Language
  langLabel: "Language",
  langEn: "EN",
  langJa: "日本語",

  // Search & categories
  searchPlaces: "Search places",
  searchPlacesAria: "Search hotel or place",
  searchFrom: "From",
  searchTo: "To",
  searchFromAria: "From · Search hotel or place",
  searchPlaceholder: "Search or paste a Maps link",
  clearStart: "Clear starting point",
  searching: "Searching…",
  searchUnavailable:
    "Search is unavailable right now — paste a Google Maps link or tap the map instead.",
  restoreSpelling: (text: string) => `Search for “${text}” instead`,
  noMatches: "No matches. Paste an address, Google Maps link, or tap the map.",
  noMatchesTouch:
    "No matches. Paste an address, Google Maps link, or long-press the map.",
  savedAndRecent: "Saved and recent",
  recent: "Recent",
  recentSearches: "Recent searches",
  savedAndRecentPlaces: "Saved and recent places",
  back: "Back",

  catResorts: "Resorts",
  catStops: "Stops",
  catFood: "Food & drink",
  catStays: "Stays",
  catOnsen: "Onsen",

  // Header & trip controls
  planRoute: "Plan route",
  directions: "Directions",
  directionsHere: "Directions here",
  useAsStart: "Use as start",
  busesFromHere: "Buses from here",
  closeSelectedPlace: "Close selected place",
  closeDirections: "Close directions",
  swapEndpoints: "Swap start and destination",
  saved: "Saved",
  savedPlaces: "Saved places",
  addDestination: "Add destination",
  from: "From",
  to: "To",
  planReturn: "Plan return",
  pickStartOnMap: "Pick start on map",
  pickDestOnMap: "Pick destination on map",
  cancelMapSelection: "Cancel map selection",
  chooseStartOnMap: "Choose the start on the map.",
  chooseDestOnMap: "Choose the destination on the map.",

  // Map controls & layers
  mapLayers: "Map layers",
  parchmentMap: "Parchment map",
  cameras: "Cameras",
  offlinePack: "Offline pack",
  changelog: "Changelog",
  layersOn: (n: number) => `${n} ${n === 1 ? "layer" : "layers"} on`,
  onTheMap: "On the map",
  mapLook: "Map look",
  busLines: "Bus lines",
  liftLines: "Lift lines",
  cams: "Cams",
  view3D: "3D",
  /** The looks of the ground, by the id `MapLayers.style` keeps. */
  mapStyles: { Alpine: "Alpine", Relief: "Relief", Sport: "Sport" },
  /** What each credit on the map is for; the names and notices after it are the sources' own. */
  mapCredits: {
    runs: "Runs",
    snow: "Snow",
    shuttle: "Shuttle",
    places: "Places",
    licences: "licences",
    terrain: "Terrain",
  },
  /** MapLibre's own words, by its ids (its `locale` option). */
  mapLibre: {
    "AttributionControl.ToggleAttribution": "Toggle attribution",
    "Map.Title": "Map",
    "Marker.Title": "Map marker",
    "NavigationControl.ResetBearing":
      "Drag to rotate map, click to reset north",
    "NavigationControl.ZoomIn": "Zoom in",
    "NavigationControl.ZoomOut": "Zoom out",
  },
  riderAvatar: "Rider avatar",
  yourPosition: "Your position",
  busWord: "bus",
  stopNamed: (n: number, name: string) => `Stop ${n}: ${name}`,
  liveCamsAt: (resort: string, n: number) => `${resort} live cameras (${n})`,
  routeChip: (selected: boolean, time: string) =>
    `${selected ? "Selected route" : "Alternate route"}, ${time}`,
  viewTable: "Table",
  viewField: "Field",
  toTable: "3D table of the valley",
  seeIn3D: "See it in 3D",
  tableFailed:
    "The 3D table didn't open: its terrain couldn't be loaded. Check your connection and try again.",
  tableTooSlow:
    "This device draws the 3D table too slowly, so you see the flat map.",
  flatMap: "Flat map",
  wholeValley: "Whole valley",
  toField: "Flat field map",
  projection: "On the table",
  hotelPins: "Hotels",
  valleyNow: "The valley now",
  summitTemps: "Summit temperatures",
  wind: "Wind",
  mostNewSnow: "Most new snow today, reported",
  mostNewSnowOld: "Most new snow in the latest reports",
  mostNewSnowModel: "Most new snow, past 24 h, model estimate",
  sunUp: (deg: number) => `Sun ${deg}° up`,
  panelsBack: "Search · Today",
  windRange: (ms: string) => `Wind ${ms} m/s`,
  airNote:
    "The forecast for this hour. Between the resorts the wind is worked out from the shape of the ground. Snow or rain falls only where it is forecast now.",
  projections: {
    air: "Weather",
    snow: "New snow",
    lifts: "Lifts running",
    buses: "Shuttles",
    sun: "Sunlight",
  },
  projectionTitle: {
    air: "Weather this hour",
    snow: "New snow",
    lifts: "Lifts running now",
    buses: "Shuttles by the timetable",
    sun: "Sunlight by the hour",
  },
  closeProjection: "Turn this layer off",
  last24h: "Last 24 h",
  snowWhen: "When",
  mostSnow: "Most snow",
  forecastFor: (day: string) => `Snow forecast for ${day}`,
  snowAheadNote: (
    part: "whole" | "daytime",
    several: boolean,
    since: string | null,
  ) =>
    `${part === "whole" ? "Night and day together" : "Today's daytime only"}${since ? ` (the part under way from ${since})` : ""}, ${several ? "lowest to highest forecast. The colour is the middle." : "from the one forecast that covers all of it."}`,
  liftLight: { all: "Running", some: "", none: "Stopped", unknown: "Unknown" },
  liftLightNote:
    "No report, no verified update interval or no line match means unknown.",
  liftsRunning: "Lifts running",
  busPulseNote:
    "The moving lights show the roads the shuttles use, not where a bus is now.",
  busesOnRoad: (n: number) => `${n} on the table now`,
  nextBusOut: (time: string, line: string, stop: string) =>
    `None on the table now. Next: ${line} from ${stop} at ${time}`,
  noMoreBuses: "No more timed shuttles today",
  busTimetableNote:
    "Placed by the timetable, not by GPS: a late bus is not where its light is. Some stop times are our estimates, and a few buses are missing.",
  sunHour: "Hour",
  sunAt: (deg: number, from: string) => `Sun ${deg}° up in the ${from}`,
  sunDown: "Sun below the horizon",
  sunNote:
    "Computed for a clear sky. A slow device draws no shadows of the ridges.",
  playDay: "Play 24 hours",
  stopDay: "Stop",
  compass: {
    N: "north",
    NE: "north-east",
    E: "east",
    SE: "south-east",
    S: "south",
    SW: "south-west",
    W: "west",
    NW: "north-west",
  },
  weatherKind: {
    clear: "clear",
    "partly-cloudy": "partly cloudy",
    cloudy: "cloudy",
    rain: "rain",
    snow: "snow",
  },
  shuttleRoute: "Shuttle route",
  allRoutes: "All routes",
  allStopPinsVisible: "All stop pins remain visible.",
  useMyLocation: "Use my location",
  yourLocation: "Your location",
  locationUnavailable: "Location is unavailable in this browser.",
  locationError: "Could not get your location.",

  // Bottom sheet
  expandDirections: "Expand directions",
  collapseDirections: "Collapse directions",
  showAllToday: "Show all of today",
  showLess: "Show less",
  expandSidePanel: "Expand side panel",
  collapseSidePanel: "Collapse side panel",

  // Right Now Home (Transit pattern)
  nearHakubaStation: "Near Hakuba Station",
  nearestStop: "Nearest bus stop",
  allBuses: "All buses",
  startsFrom: {
    here: "from where you are",
    hotel: "from My hotel",
    station: "from Hakuba Station",
  },
  nextDepartures: "Next departures",
  noUpcomingBuses: "No upcoming shuttles right now.",
  // day: null for tomorrow
  firstBus: (day: string | null, time: string, line: string, stop: string) =>
    `No more shuttles today. First ${day === null ? "tomorrow" : `on ${day}`}: ${time}, ${line} from ${stop}`,
  firstBusTo: (time: string, line: string, to: string) =>
    `First bus tomorrow: ${time}, ${line} to ${to}`,
  morningBrief: "Morning brief",
  loadingDepartures: "Loading departures…",
  // from an hour on without the "in": it has to fit the time column
  inMinutes: (m: number) =>
    m <= 0 ? "Now" : m < 60 ? `in ${m} min` : formatDuration(m * 60),
  walkMin: (m: number) => `${m} min walk`,
  chipMyHotel: "My hotel",
  setAsHotel: "Set as My hotel",
  todaysSnow: "Today's snow",
  // no report is from today: said by its day in each row
  lastSnow: "Last reported snow",
  topResortsBySnow: "Top resorts by snow",
  openNow: "Open",
  closedNow: "Closed",
  // resorts outside Hakuba Valley (SPEC-japan-resorts)
  viewJapan: "Japan",
  viewHakuba: "Hakuba",
  toJapan: "All ski resorts in Japan",
  toHakuba: "Back to Hakuba Valley",
  /** Weathernews' own steps: how much of the resort can be skied, not whether a lift runs now */
  runsOpen: {
    open: "All runs open",
    mostly_open: "Most runs open",
    partly_open: "Some runs open",
    closed: "Closed",
    before_opening: "Not open yet this season",
    season_over: "Season over",
  },
  runsOpenUnknown: "Not known if open",
  resortsInView: "Ski resorts in view. Arrow keys to choose, Enter to open.",
  noResortsInView: "No ski resort in view.",
  liftsNotReported:
    "Nobody we read publishes how many lifts run here. The badge at the top is what Weathernews says of the runs.",
  liftsNotListed: "Nobody we read publishes how many lifts run here.",
  shareResort: "Share this resort",
  tableHere: "This resort now",
  runsOpenNow: "Runs open now",
  runsOpenShort: {
    open: "All",
    mostly_open: "Most",
    partly_open: "Some",
    closed: "Closed",
    before_opening: "Not yet",
    season_over: "Over",
  },
  runsLight: { all: "All", some: "Some", none: "None", unknown: "No report" },
  runsOpenNote:
    "How much of a resort is open, as Weathernews lists it. Not which runs or lifts.",
  snowElsewhereNote:
    "Nobody reports new snow for resorts outside Hakuba: this is a weather model's estimate, for the resort on the table.",
  airElsewhereNote:
    "The forecast for this hour at the summit. Wind is drawn only where its direction is known.",
  noTerrainHere:
    "No 3D table or parchment map: the terrain data shows no slope here, as at an indoor ski slope.",
  noReportsHere:
    "Weathernews doesn't list this resort, so its snow depth and whether it is open are not known.",
  reportsFailed: "Couldn't load the snow reports.",
  forecastLoading: "Loading the forecast…",
  forecastFailed: "Couldn't load the forecast.",
  noForecastHere: "There is no forecast for this resort.",
  mappedLifts: "Lifts",
  fromOpenSkiMap:
    "Heights, runs and lifts as mapped on OpenStreetMap (OpenSkiMap); some may be missing.",
  lookOnOfficialSite:
    "Look for lift status, cameras and a trail map on the official site",
  openInGoogleMaps: "Google Maps",
  nearbyRestaurants: "Nearby restaurants",
  // open this season, at an hour when nobody tells us whether a lift runs
  inSeason: "In season",

  // Modes & Directions (Citymapper pattern)
  travelMode: "Travel mode",
  modeBus: "Bus",
  modeWalk: "Walk",
  modeLift: "Lift",
  tagFastest: "Fastest",
  tagEarliest: "Earliest",
  tagLeastWalking: "Least walking",
  etaPrefix: "ETA ~",
  arrivePrefix: "Arrive ~",
  startNav: "Start",
  startNavAria: "Start navigation",
  previewNav: "Preview",
  previewNavAria: "Preview route",
  findingRoute: "Finding route…",
  longWalkNote: "That's a long walk — consider the bus.",
  seeBuses: "See buses",
  winterSpeedNote:
    "Typical road speeds, no live traffic or snow. Expect longer in winter.",
  routeOptions: "Route options",
  stepsLabel: "Steps",
  showAllSteps: (n: number) => `Show all ${n} steps`,
  setStartHint:
    "Type a place above, or click the map, to set your starting point.",
  setStartHintTouch:
    "Type a place above, or long-press the map, to set your starting point.",

  // Bus Panel
  leaveBy: "Leave by",
  leaveAfter: "Leave after",
  freePassOnly: "Free shuttles only",
  nightBus: "Night bus",
  busOptions: "Shuttle options",
  findingBuses: "Finding buses…",
  busLoadError: "Couldn't load shuttle times right now.",
  noServiceDate: "No shuttle service on this date",
  boardAt: "Board",
  getOffAt: "Get off",
  walkLabel: "walk",
  waitLabel: "wait",
  minutesToSpare: (m: number) => `Tight: ${m} min to spare`,
  totalLabel: "total",
  startBusJourney: "Start bus journey",
  busPathApprox: "Bus path on the map is approximate.",
  allLinesAtStop: "All lines at this stop",

  // What a number is, said the same way everywhere (SPEC-snow-presentation)
  kindChecked: "Checked",
  snowSurfaceHeading: "Snow surface",
  kindReported: "Reported",
  // before a report's time: resorts revise their numbers during the day
  kindUpdated: "Updated",
  kindModel: "Model estimate",
  kindForecast: "Forecast",
  olderThan90Min: "Older than 90 minutes",
  newSnowToday: "New snow today",
  newSnowOldDay: "New snow, earlier report",
  newSnow24h: "New snow, 24 h",
  newSnowWord: "New snow",
  estimateNote: (label: string) =>
    `“${label}” is a weather model's estimate, not a measurement.`,
  summitWord: "Summit",
  baseWord: "Base",
  depthAtSummit: "Summit depth",
  partlyOpen: "Partly open",
  noLiftsRunning: "No lifts running",
  noReportToday: "No report today",
  liftsOpenOf: (open: number, total: number) =>
    `${open} of ${total} lifts open`,
  elevationProfile: "Slope from the summit to the base",
  pointHeightUnknown: (point: string) =>
    `The height of ${point} isn't published, so its pin sits mid-slope.`,
  pointNotSaid:
    "The resort doesn't say where it measured, so the depth's pin sits mid-slope.",
  straightProfile: "Straight line between the resort's stated heights.",
  fullReport: "Full report",
  lessWord: "Less",
  saveWord: "Save",
  skiDayOf: (day: string) => `Snowfall forecast, ${day}`,
  overnight: "Overnight",
  daytime: "Daytime",
  allOfPart: (part: string, hours: string) => `${part}, all of ${hours}`,
  hourByHour: "Hour by hour",
  atTheSummit: "At the summit",
  flags: {
    strong_wind: "Strong wind",
    night_freeze: "Night freeze",
    day_thaw: "Day thaw",
  },
  surfaces: {
    powder: "Powder",
    groomed: "Groomed",
    icy: "Icy",
    wet: "Wet snow",
    spring: "Spring snow",
  },
  aboutMountain: "The mountain",
  departedWord: "Left",
  cachedWord: "cached",
  sortDepth: "Snow depth",
  sortNearest: "Nearest",
  sortLiftsOpen: "Lifts open",
  colNew: "New cm",
  colDays: "3 days",
  colBus: "Bus",
  threeDays: (cm: string) => `next three ski days ${cm} cm`,
  busRide: (time: string) => `${time} by bus`,
  walkAway: (time: string) => `~ ${time} walk`,
  // Resort details & Snow contract (T1)
  details: "Details",
  lifts: "Lifts",
  liftsReportedOf: (n: number) =>
    `Of the ${n} lifts in the resort's daily status.`,
  liftsOnMountain: "Total lifts on the mountain",
  gondolas: (n: number) => `${n} ${n === 1 ? "Gondola" : "Gondolas"}`,
  chairLifts: (n: number) => `${n} ${n === 1 ? "Chair lift" : "Chair lifts"}`,
  baseElevation: "Base elevation",
  summitElevation: "Summit elevation",
  verticalDrop: "Vertical",
  totalRuns: "Total runs",
  downhillRuns: "Downhill runs",
  skiableArea: "Skiable area",
  runLength: "Run length",
  snowDepthWord: "Depth",
  snowReportedDepth: "Reported depth",
  snowAsOf: "As of",
  snowOldAsOf: (when: string) => `Snow as of ${when}`,
  estShort: "est.",
  reportedShort: "reported",
  snowLineReported: (cm: number) => `${cm} cm reported`,
  snowLineModel: (cm: number) => `${cm} cm summit (model est.)`,
  snowLineNew: (cm: number) => `${cm} cm new (model est.)`,
  liveCams: (n: number) => `Live Cams (${n})`,
  loadingRunsLifts: "Loading runs and lifts…",
  failedRunsLifts: "Couldn't load the runs and lifts.",
  measuredFromOsm: "Measured from OpenSkiMap's runs and lifts",
  sources: "Sources",

  // Sort & Ranking
  sortBy: "Sort by",
  sortWalkTime: "Walk time",
  sortRuns: "Total runs",
  sortArea: "Skiable area",
  sortRunLength: "Run length",
  maxWalk: "Max walk",
  any: "Any",
  nightSkiing: "Night skiing",
  hakubaValleyPass: "Hakuba Valley pass",
  rankingResorts: "Ranking resorts…",
  rankingError: "Couldn't rank resorts right now. Please try again shortly.",
  noResortsMatch: "No resorts match these filters.",

  // Explore / Village Guide
  exploreHakuba: "Explore Hakuba",
  exploreShort: "Explore",
  hakubaValley: "HAKUBA VALLEY",
  aroundTheValley: "Around the valley",
  meetInHakuba: "Meet in Hakuba",
  skiPassport: "Ski passport",
  closeGuide: "Close guide",
  guideRentals: "Rentals",
  guideShops: "Shops",
  guideFood: "Food",
  guideOnsen: "Onsen",
  guideMeet: "Meet",
  guidePassport: "Passport",
  resortsVisited: (n: number, total: number) =>
    `${n} / ${total} resorts visited`,
  passportHint: "Check in at each resort to collect its stamp on this device.",
  visits: (n: number) => `${n} visits`,
  publicMeetingPoint: "Public meeting point",
  meetAtJst: "Meet at (JST)",
  meetPrivacyNote:
    "Only the public place and meeting time are shared. Everyone chooses their own start.",
  meetPassed: "This meeting has passed. Choose a new time.",
  changeTime: "Change time",
  planMyRoute: "Plan my route",
  copyLink: "Copy link",
  meetingLinkCopied: "Meeting link copied",
  compareWalkGear: "Compare the walk with gear to",
  timeAtStop: "Time at the stop",
  showOnMap: "Map",
  meetHere: "Meet here",
  meetLine: (when: string, name: string) => `Meet ${when} JST · ${name}`,
  meetAtPlace: (name: string) => `Meet at ${name}`,
  website: "Website",
  addToWalkingRoute: "Add to walking route",
  connectAiAssistant: "Connect an AI assistant",

  // Offline (T5)
  offlineSnowAsOf: (when: string) => `Offline · snow as of ${when}`,
  offlineNoTimestamp: "Offline · showing saved data",

  // /connect page (T2)
  connectTitle: "Connect an AI assistant",
  // null: the number of tools isn't known (loading, or the list failed)
  connectSubtitle: (n: number | null) =>
    `Give your assistant access to ${n === null ? "" : `${n} `}read-only tools for places, walking routes, snow, resorts and shuttle schedules in Hakuba Valley.`,
  connectManualSetup: "Manual setup for other apps",
  connectManualDesc:
    "In a compatible app, choose Streamable HTTP and set authentication to None.",
  connectDevNote:
    "Local test server only. Open this page on the live map for a public URL.",
  connectServerUrl: "Server URL",
  connectCopyUrl: "Copy URL",
  connectCopied: "Copied",
  connectCopyManual: "Copy the selected URL manually",
  connectRegisteredTools: "Registered MCP tools",
  connectToolsLoading: "Loading registered tools…",
  connectToolsError: "Could not load the live tool list from the MCP server.",
  connectChooseChatApp: "Choose your chat app",
  connectChatGptDesc:
    "On the web, look for Plugins → + → Add custom MCP server. Add Hakuba with the URL above and select it in a chat. Availability depends on your plan and workspace permissions.",
  connectOtherApps:
    "Other apps need support for remote MCP. Pasting the URL into a message alone won’t connect the tools.",
  connectTryAsking: "Try asking",
  connectSamplePrompt:
    "“From Hotel Hakuba, compare walking and taking a shuttle to Happo-One tomorrow at 8 am Japan time.”",
  connectPrivacyNote:
    "Your assistant sends tool inputs such as place names and coordinates to Hakuba Ski Map. Use a nearby public landmark for privacy. Bus times are timetable estimates. Public access is rate limited.",
  connectHelpPrivacy: "Help and privacy",
  connectAbout:
    "Hakuba Ski Map is an independent in-destination guide by jie-hong-lin. If a tool is busy, wait a minute and retry. To report a problem, include the tool name and approximate time without your private location.",
  emailSupport: "Email support",
  privacyPolicy: "Privacy policy",

  // ClaudeHint
  askClaudeTitle: "Ask Claude about shuttles",
  askClaudeExample:
    "“Which bus goes from Hotel Hakuba to Happo-One after 8 am tomorrow?”",
  openInClaude: "Open in Claude",
  watchTour: "Watch tour · 20s",
  closeTour: "Close tour",

  // Main flows: trip, bus, resort list, saving
  mapWord: "Map",
  closeWord: "Close",
  shareSnowCard: "Share snow card",
  shareWord: "Share",
  saveImage: "Save image",
  tryAgain: "Try again",
  cardShape: "Shape",
  cardShapes: { feed: "Post 4:5", story: "Story 9:16" },
  drawingCard: "Drawing the card…",
  briefTitle: "Hakuba this morning",
  powderPick: "Powder Pick",
  noPick: "No pick today",
  // read on a later day, as a page kept offline is
  briefOld: {
    title: "Hakuba morning report",
    powderPick: "Powder Pick",
    noPick: "No pick",
    order: "Most new snow first; a tie goes to more lifts open.",
  },
  noPickWhy: (
    why: "too_few_reports" | "no_new_snow" | "only_closed",
    n: number,
  ) =>
    why === "only_closed"
      ? "Only closed resorts report new snow today"
      : why === "no_new_snow"
        ? "No resort reports new snow today"
        : n === 0
          ? "No resort has reported new snow yet today"
          : `Only ${n} ${n === 1 ? "resort has" : "resorts have"} reported new snow so far today`,
  briefOrder: (n: number, total: number) =>
    `${n} of ${total} resorts have reported new snow today. Most new snow first; a tie goes to more lifts open.`,
  briefNumbers: {
    newSnow: "New snow today",
    depth: "Depth",
    lifts: "Lifts open",
  },
  notReported: "Not reported",
  readingReports: "Reading the snow reports…",
  briefFailed:
    "The snow reports can't be read right now. Try again in a few minutes.",
  runsLiftsCredit: "Runs and lifts",
  /** Said before Copernicus' notice, which its licence wants word for word. */
  terrainCredit: "Terrain",
  openTheMap: "Open the map",
  seeOnMap: (name: string) => `See ${name} on the map`,
  resortOffMap: (name: string) => `${name} is no longer on the map.`,
  cardFailed: "The card couldn't be drawn. Check your connection.",
  startWord: "Start",
  fromHere: "From here",
  selectedPlace: "Selected place",
  categoriesLabel: "Categories",
  filtersLabel: "Filters",
  whereTo: "Where to?",
  removeDestination: "Remove destination",
  tripLabel: "Trip",
  stopN: (n: number) => `Stop ${n}`,
  removeStopN: (n: number) => `Remove stop ${n}`,
  moveStopN: (n: number, dir: "up" | "down") => `Move stop ${n} ${dir}`,
  searchOrTapMap: "Search, or tap the map",
  savePlace: (name: string) => `Save ${name}`,
  savedPlace: (name: string) => `Saved: ${name}`,
  saveToList: "Save to list",
  hotelIsStart: "Your trips start here",
  newListName: "New list name",
  newListHint: "+ New list",
  addList: "Add list",
  addWord: "Add",
  doneWord: "Done",
  droppedPin: "Dropped pin",
  chosenPlace: "Chosen place",
  goHere: "Go here",
  startHere: "Start here",
  addStop: "Add stop",
  busStop: "Bus stop",
  resortWord: "Resort",
  chooseResort: "Choose a resort…",
  rankingFallback:
    "Couldn't rank resorts right now. You can still choose one here.",
  noRouteFound:
    "No route found between these points. Try a point closer to a road.",
  routingUnavailable:
    "Routing is unavailable right now. Please try again shortly.",
  routeError: "Something went wrong loading the route.",
  rankedResorts: "Ranked resorts",
  worldN: (n: number | undefined) => `World ${n}`,
  stamped: "★ stamped",
  notStamped: "☆ not yet",
  noRoute: "no route",
  resortStats: "Resort stats",
  walkTimeSource: "OpenStreetMap roads, Valhalla router",
  opensNewTab: "(opens in a new tab)",
  runEasy: "Easy",
  runIntermediate: "Intermediate",
  runAdvanced: "Advanced",
  runFreeride: "Freeride",
  runUnknown: "Unknown",
  checkIn: "Check in",
  findingYou: "Finding you…",
  noGeolocation: "This device can't share its location",
  tooFar: (distance: string, name: string) =>
    `You're ${distance} from ${name}'s base`,
  imprecise: "Can't place you precisely: try again in the open",
  checkedIn: "Checked in",
  visitLogged: "Visit logged for today",
  alreadyCheckedIn: "Already checked in today",
  locationOff: "Location is off for this site",
  locationFailed: "Couldn't get your location",
  minutesOnly: (m: number) => `${m} min`,
  sortWord: "Sort",
  sortArrival: "Earliest arrival",
  sortWalk: "Shortest walk",
  scheduledTimes: "Scheduled times.",
  expectedWord: "Expected",
  basedOnLast: "Based on last season's timetable.",
  newerOut:
    "A newer timetable is out and will be added soon, so check before you go.",
  notPublishedYet:
    "The operator hasn't published this season's yet, so check before you go.",
  timetableNote:
    "Timetables may change without notice and buses can be full — arrive early. Source:",
  timetableSource: "Hakuba Valley shuttle timetables",
  rideFare: (yen: string) => `Adult ¥${yen}`,
  rideFree: "Free shuttle",
  eligiblePass: " · free with an eligible pass",
  transferFare:
    "V1/V2 transfers are included within one hour of online payment. Show your confirmation or receipt. Tap payments cover one ride only.",
  fareNote:
    "No cash on the Hakuba Valley Shuttle (V1, V2): pay online or tap to pay, or show an eligible lift pass.",
  fareSource: "Fares and passes",
  journeyLabel: "Journey",
  stopsCount: (n: number) => `${n} ${n === 1 ? "stop" : "stops"}`,
  timeNotPublished: "time not published",
  timesNotPublished: "times not published",
  stopTimesNotPublished: "stop times not published",
  walkTo: (time: string, place: string) => `Walk ${time} to ${place}`,
  departsFrom: (place: string) => `Departs ${place}`,
  lineWord: "Line",
  arriveWord: "Arrive",
  estimatedNote:
    "≈ estimated from road time: this line publishes only its first stop's time.",
  lineTimetable: (line: string) => `${line} timetable`,
  awaitingReview:
    "The latest shuttle timetables are transcribed but still awaiting review, so they aren't shown yet.",
  nextFrom: (date: string) => ` — next from ${date}`,
  dateExpected: " That date is expected from last season's timetable.",
  newTimetableSoon: " A new timetable is out and will be added soon.",
  seeSchedule: (date: string) => `See ${date} schedule`,
  checkTomorrow: "Check tomorrow 08:00",
  noMoreToday: (free: boolean): string =>
    free
      ? "No free shuttles after this time today."
      : "No more departures after this time today.",
  noneToResort: (free: boolean) =>
    `No ${free ? "free" : "more"} shuttles to this resort after this time.`,
  withAChange: "With a change of bus",
  changesCount: (n: number) => (n === 1 ? "1 change" : `${n} changes`),
  changeHere: (time: string, stop: string) => `Change at ${stop}: ${time}`,
  changeOnFoot: (time: string, stop: string, walk: string) =>
    `Change: ${time}, with up to ${walk} on foot to ${stop}`,
  findingChanges: "Looking for trips with a change…",
  changesFailed: "Couldn't check trips with a change.",
  noDirectToResort: (free: boolean) =>
    `No direct ${free ? "free " : ""}shuttle to this resort after this time.`,
  noneToPlace: (free: boolean) =>
    `No ${free ? "free" : "direct"} shuttle to this place after this time.`,
  shuttlesToResorts: "Shuttles to resorts",
  stopOrderVaries:
    "Where stop times aren't published, the stop order may vary.",
  fromTowards: (from: string, to: string) => `from ${from} towards ${to}`,
  findingNight: "Finding night buses…",
  noNight: "No night bus from nearby stops at this time.",
  passedWord: "(passed)",
  busStopsLabel: "Bus stops",
  loadingWord: "Loading…",
  loadingTerrain: "Loading the mountains…",
  noGraphics: "This browser can't draw the map.",
  noGraphicsHelp:
    "It needs WebGL 2: turn on graphics acceleration or try another browser. Search, shuttle times and snow still work.",
  linesFailed: "Couldn't load the lines.",
  noLines: "No line stops here that day.",
  linesHere: "Lines at this stop",
  boardingOnly: " · boarding only",
  dropOffOnly: " · drop-off only",
  toward: (place: string) => `to ${place}`,
  nextTimes: (times: string, arrives: boolean) =>
    `${arrives ? "Arrives" : "Next"} ${times}`,
  serviceEnded: "Service ended",
  noTimePrinted: "No time printed at this stop",
  lastTime: (time: string, arrives: boolean) =>
    ` · Last ${arrives ? "arrival" : "departure"} ${time}`,
  runsOn: (from: string, to: string) => ` · runs ${from}–${to}`,
  freeWithPass: " · free with a Hakuba Valley pass",
  linesExpected:
    "Times expected from last season's Hakuba Valley Promotion Board timetables; this season's aren't out yet.",
  linesPublished:
    "Times from the Hakuba Valley Promotion Board's published timetables.",
  livePositions: "Live bus positions:",
  officialMap: "Hakuba Valley Promotion Board map",

  // Saved, navigation, village guide
  savedTitle: "★ Saved",
  backToLists: "Back to lists",
  closeSaved: "Close saved",
  linkCopied: "Link copied",
  removeFrom: (list: string) => `Remove from ${list}`,
  listEmpty: "No places in this list yet.",
  shareList: "Share this list",
  placesCount: (n: number) => `${n} ${n === 1 ? "place" : "places"}`,
  showOnMapTitle: "Show on map",
  showNameOnMap: (name: string) => `Show ${name} on map`,
  deleteListNamed: (name: string) => `Delete list ${name}`,
  savedOnDevice:
    "Saved places are stored on this device only. Share a list to keep a copy or move it to your phone.",
  noteLabel: "Note",
  addNote: "Add a note",
  startFromHere: "Start from here",
  switchToWalk: "Switch to Walk",
  importTitle: (n: number, list: string) =>
    `Add ${n} ${n === 1 ? "place" : "places"} to “${list}”?`,
  andMore: (n: number) => `…and ${n} more`,
  importNote:
    "Someone shared this list with you. It will be saved on this device.",
  cancelWord: "Cancel",
  addToSaved: "Add to Saved",
  importFailed: "Can't import this list",
  navDenied:
    "Location is off for this site. Allow location in your browser's site settings, then start again.",
  navUnavailable:
    "Can't find your location right now. Step outside or wait a moment, then start again.",
  navInsecure:
    "Navigation needs a secure (https) page to use your location. Open the https address of this site.",
  navUnsupported:
    "This browser can't share your location, so it can't navigate.",
  nextTurn: "Next turn",
  navPaused: "Navigation paused",
  findingLocation: "Finding your location…",
  tapAllow: "Tap Allow if your browser asks to use your location.",
  rerouting: "Rerouting…",
  offRoute: "Off route",
  destinationWord: "Destination",
  headToRoute: "Head to the route",
  farPreview: "You're far from this route: previewing it",
  rerouteFailed: "Can't reroute — continue to the blue line",
  thenWord: "Then",
  recentre: "Re-centre",
  tripProgress: "Trip progress",
  arrivedNav: "You've arrived",
  waitingGps: "Waiting for GPS…",
  noLiveTraffic: "Live traffic unavailable · typical road speeds",
  exitNav: "Exit navigation",
  thenBus: (route: string, from: string, at: string) =>
    `Then ${route} from ${from} at ${at}`,
  dueNow: "due now",
  leftAgo: (m: number) => `left ${m} min ago`,
  expectedTimes: "Expected times (based on last season)",
  estimatedTimes: "≈ estimated from road time",
  scheduledWord: "Scheduled times",
  noLiveBus: "no live bus position",
  busJourney: "Bus journey",
  busProgress: "Bus progress",
  waitAt: (stop: string) => `Wait at ${stop}`,
  arrivedAt: (stop: string) => `You've arrived at ${stop}`,
  getOffNext: (stop: string) => `Get off at ${stop} — next stop`,
  stopsToGo: (n: number | string, next: string) =>
    `${n} stops to go · next ${next}`,
  onTheBus: "I'm on the bus",
  meetingUnavailable: "Meeting point unavailable",
  meetingLoading: "Loading meeting point…",
  shareMeeting: "Share meeting",
  meetingLink: "Public meeting link",
  copyBelow: "You can copy the link below.",
  fromStart: (time: string) => `From start ~${time} `,
  carryGear: (time: string) => `Carry gear ~${time}`,
  walkUnavailable: "Walk estimate unavailable",
  walkThenBus: (place: string, time: string) =>
    `Walk now · Check buses to ${place} after ${time} JST`,
  guideNote:
    "Approximate pins · © OpenStreetMap contributors. Check availability and hours with the business. Walking estimates exclude fitting and shopping.",
  /** The API's label for a search result, by its English text; missing = shown as sent. */
  placeTypes: {} as Record<string, string>,
  /** A `YYYY-MM-DDTHH:mm` value as text; null = the browser's own format is right. */
  dateTimeText: null as ((value: string) => string) | null,
  listNames: {
    starred: "Starred",
    favorites: "Favorites",
    "want-to-go": "Want to go",
  } as Record<string, string>,
  snowSurface: {} as Record<string, string>,
  importDamaged: "This link is damaged or incomplete.",
  importNotSaved: "This isn't a saved-places link.",
  importTooMany: (max: number) =>
    `A shared list can hold at most ${max} places.`,
  importMalformed: "This link has a malformed place.",
  importNoRoom: (list: string, max: number) =>
    `Couldn't add “${list}”: Saved holds at most ${max} lists`,
  importAlready: (list: string) => `“${list}” already has these places`,
  importAdded: (n: number, list: string) =>
    `Added ${n} ${n === 1 ? "place" : "places"} to “${list}”`,
  busNoteFar:
    "Bus guidance works near the start. You're far from it right now.",
  skiWords: {} as Record<string, string>,
  whichLine: "Which one?",
  noLineName: "No name on the map",
  heightProfile: "Height profile",
  profileNoPoint: "No point picked: use the arrow keys",
  profileAlong: (at: string, km: string) => `${at}, ${km} km along`,
  profileHint: "Move along the profile to find the spot on the map",
  stampEarned: "Stamp earned!",
  claudeVideo: "How to add Hakuba Ski Map in Claude",
  claudeSteps:
    "Find Hakuba Ski Map by jie-hong-lin in Claude’s directory. Sign in, add it and choose Try in chat. No server URL needed.",
  claudeTourNote:
    "For January 20, 2027, the scheduled trip above runs from 8:14 to 8:19 am JST. Check the timetable for your date.",
  liveCamsOf: (resort: string) => `${resort} · Webcams`,
  camLiveNow: "Live now",
  camConnecting: "Connecting to the camera…",
  camUnavailable: "Can't get the picture right now",
  camUnavailableHint:
    "This camera isn't streaming, or it can't be reached from here.",
  openCameraSource: "Open the source page ↗",
  cameraFeeds: "Camera feeds",
  openCamera: (name: string) => `Open ${name} ↗`,
  viaSource: (host: string) => `via ${host}`,
  startingPoint: "Starting point",

  // Error page
  errorTitle: "Something went wrong",
  errorBody:
    "The map stopped. If you were navigating, check the road and your surroundings, then try again.",
  errorRef: (digest: string) => `Ref: ${digest}`,

  // Changelog
  changelogIntro: "What changed in Hakuba Ski Map, newest first.",
  changelogEnglish: null as string | null,
  changelogSource: "CHANGELOG.md on GitHub",
  changelogUnreleased: "Latest",
  changelogKinds: {} as Record<string, string>,
  pickEndpoint: "Pick an endpoint on the map",

  // Browser Agent (WebMCP) & Activity HUD
  agentHudLabel: "Browser AI agent activity",
  agentTraceTitle: "Agent activity",
  agentTraceSubtitle: (n: number) =>
    `${n} tool ${n === 1 ? "call" : "calls"} in this tab · browser-only`,
  agentUndo: "Undo",
  agentClearTrace: "Clear agent trace",
  agentRunning: "Running…",
  agentWorking: (action: string) => `Working · ${action}…`,
  agentStepsCount: (n: number) => `${n} ${n === 1 ? "step" : "steps"}`,
  agentCopyMapLink: "Copy map link",
  agentInspectPayload: "Inspect JSON",
  agentHidePayload: "Hide JSON",
  agentLocalPrivacyNote:
    "Tools run in your browser tab with your own AI assistant. My hotel and saved places stay on this device.",
  webMcpTitle: "Ask inside Chrome (WebMCP)",
  webMcpSubtitle:
    "Open Hakuba Ski Map in Chrome and ask your browser AI assistant directly. It can read your saved My hotel, check snow & shuttles, and update the live map with one-click Undo.",
  webMcpReady: (api: string) => `Ready · ${api}`,
  webMcpStandby: "Browser flag needed",
  webMcpGeminiTitle: "Gemini in Chrome",
  webMcpGeminiDesc:
    "Open Hakuba Ski Map in Chrome and open the Gemini side panel. Ask for today's snow, shuttles from My hotel, or a resort view — Gemini discovers the page's WebMCP tools automatically.",
  webMcpChatGptTitle: "ChatGPT Chrome extension",
  webMcpChatGptDesc:
    "With ChatGPT's Site tools (WebMCP) enabled in Chrome or the ChatGPT desktop app, ChatGPT can call Hakuba Ski Map's page tools and control the map in place.",
  webMcpClaudeTitle: "Claude in Chrome & Claude chat",
  webMcpClaudeDesc:
    "Claude chat uses the remote /mcp connector below from any device; in Chrome, Claude in Chrome can read the map and open any shareable route link.",
  webMcpFlagTitle: "Enable WebMCP in Chrome",
  webMcpFlagDesc:
    "This browser hasn't exposed document.modelContext yet. In Chrome 149+, enable the flag and relaunch:",
  webMcpTryToolsTitle: "Test browser tools live",
  webMcpPresetSnow: "Check Hakuba snow",
  webMcpPresetSearch: "Search Hotel Hakuba",
  webMcpPresetMap: "Build Happo bus link",
  webMcpOpenResultOnMap: "Open on live map",
  webMcpBrowserTools: (n: number) => `Browser WebMCP tools (${n})`,
  webMcpBadgeReadOnly: "Read-only",
  webMcpBadgeMapControl: "Live map · Undoable",

  // Guided Chrome WebMCP Tour
  webMcpTourOpen: "Guided tour · 4 steps",
  webMcpTourClose: "Close guided tour",
  webMcpTourLabel: "Chrome WebMCP guided tour",
  webMcpTourAgentLabel: "Choose your Chrome assistant",
  webMcpTourAgentGemini: "Gemini in Chrome",
  webMcpTourAgentChatGpt: "ChatGPT extension",
  webMcpTourStepCounter: (step: number, total: number) =>
    `Step ${step} of ${total}`,
  webMcpTourPrev: "Back",
  webMcpTourNext: "Next step",
  webMcpTourDone: "Open live map",
  webMcpTourCopyPrompt: "Copy prompt",
  webMcpTourCopiedPrompt: "Copied",
  webMcpTourStep1Title: "1. Open Hakuba Ski Map in Chrome",
  webMcpTourStep1Ready:
    "WebMCP is already active in this browser — no flags or server URLs needed.",
  webMcpTourStep1Flag:
    "Open this site in Chrome 149+ (or enable chrome://flags/#enable-webmcp-testing if using an older build).",
  webMcpTourStep2Title: "2. Save “My hotel” locally (optional)",
  webMcpTourStep2Desc:
    "Search your hotel on the map and tap “Set as My hotel”. Your browser assistant can read it locally via get_map_context without ever sending your hotel to a server.",
  webMcpTourStep2Saved: (name: string) => `My hotel saved: ${name}`,
  webMcpTourStep2None: "No My hotel saved in this browser yet",
  webMcpTourStep3Title: "3. Ask your Chrome assistant",
  webMcpTourStep3Gemini:
    "Click the Gemini icon in Chrome’s top-right toolbar while on Hakuba Ski Map, then paste one of these prompts:",
  webMcpTourStep3ChatGpt:
    "Open the ChatGPT Chrome extension side panel (with Site tools enabled) while on Hakuba Ski Map, then paste one of these prompts:",
  webMcpTourPrompt1Label: "Powder + earliest shuttle",
  webMcpTourPrompt1:
    "Which Hakuba resort has the most reported new snow today, and what is the earliest shuttle from my hotel after 8 am? Show it on the map.",
  webMcpTourPrompt2Label: "Night skiing filter",
  webMcpTourPrompt2:
    "Rank Hakuba resorts with night skiing from my hotel and switch the map to show the closest one.",
  webMcpTourPrompt3Label: "3D snow layer",
  webMcpTourPrompt3:
    "Switch to the 3D table with the new snow layer on and open Happo-One.",
  webMcpTourStep4Title: "4. Watch the live map & Undo anytime",
  webMcpTourStep4Desc:
    "Every tool call appears in a floating Agent Activity pill at the bottom of the map. Tap it to inspect sources (official resort reports vs Open-Meteo model estimates), map diffs, or tap Undo to revert immediately.",
  webMcpTourPreviewSummary: "Showing earliest shuttle to Happo-One",
};

export type Messages = typeof en;
