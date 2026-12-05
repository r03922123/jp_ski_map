# Start and destination selection

Takeover phase: tidy. Approved and implemented locally. Production rollout is pending.

## Evidence

- Google Maps desktop shows both editable endpoint fields and swap immediately
  when Directions opens, even with both endpoints empty. The panel occupies
  the left side and the map stays visible on the right. With a route, the same
  fields remain above the itinerary and the collapse control stays at the panel
  edge. REA screenshots `ev_98bf9277492276e935a5aafa63966e3c48f8bad4caf3942633de3c70267db381`
  and `ev_6e456395e096b58bbb158147fa7dda9a7ff6dc027483d60bd64d10e0589b2f8a`.
  These are static desktop captures. Earlier human-driven destination editing
  is recorded in the [behavior cards](behaviour-cards.md).
- Production Hakuba, 1440 × 900: selecting Hakuba Tokyu Hotel from the launch
  search immediately sets it as the origin. Selecting Directions on that card
  moves the hotel to To and clears From. REA
  `ev_f1f29fc4d5685d97daa0a6475a6ec656d16ce54848b8ad0d7bd5cbd2c635935d`.
- Production Hakuba with a route, 393 × 852 and 1440 × 900: typing Tsugaike
  into To opens local suggestions with matching place kinds. The Happo-One
  destination stays in the URL and the previous ETA remains visible.
  REA `ev_3c5c957440559a5b541eaa14c9518f1e81724b6f9e6d1986f9ac97b0ae637271`
  and `ev_d90a2b42db0ba1e3a047521aaef2ba4b904b1f1cba9028255faa83c6524e8198`.
  The phone viewport was Chromium emulation.

## Proposed interaction

| State | Desktop | Phone |
| --- | --- | --- |
| Explore | Keep the existing search. Add a visible Plan route action beside it. | Keep the map first with a reachable Plan route action beside search. |
| Plan route opened | The existing left panel shows labeled From and To fields together, plus swap. Either endpoint can be set first. The map remains available. | Keep From and To in one compact top card. Use the lower sheet for Walk and Bus options and the eventual trip answer. |
| Editing one endpoint | Suggestions belong to the active field. Typing is a draft. Selection changes that endpoint only. | Keep the active field and results reachable while the keyboard is open. Close or Escape restores the committed label and route. |
| Place selected outside Directions | Give the place two explicit actions, Use as start and Directions here. Directions here fills To and preserves an existing From. | Same actions in the place card above the map or sheet, with a reachable close control. |
| Route ready | Draw the route clear of the panel. Keep endpoint fields and swap above the route answer. Collapse preserves the map camera. | The top card stays editable and the bottom sheet keeps the key itinerary summary and next action visible. |

Use Hakuba's existing visual language, resort labels, Bus and Walk modes, and
local place search. Keep route and browser session state separate from
uncommitted input. Allow explicit map point selection for the active endpoint
through a labeled action. A passive tap or pan must preserve the trip.

## Slices and checks

1. Add an explicit route-entry state using the existing TripCard, BottomSheet,
   SearchBox and destination input. Prove that empty From and To are usable in
   either order at 320 px, 393 px and desktop, and that existing shared links
   still restore their endpoints. Add a failing Playwright test first.
2. Give place results explicit origin/destination actions. Prove a user can
   pick hotel → resort and resort → hotel, that Directions here never replaces
   a committed From, and that cancel, swap, clear and Back preserve the
   intended fields, focus, and route. Run search, back-button, trip-card and
   URL-state checks plus web typecheck and Biome.
3. Capture matching before and after views at 320 × 740, 393 × 852 and
   1440 × 900. Check the map and route framing with both panels and with the
   keyboard open. Use a preview for owner review before merge or production
   rollout.

The one-field explore path currently sets the origin immediately. The
proposed place actions add one deliberate choice there so a resort search can
become the destination without first committing it as the start.

## Implementation handoff

The local preview includes either endpoint order, explicit search-result
actions, independent draft fields, and an armed map picker for the selected
endpoint. Browser Back clears a newly picked destination before closing
route setup. Shared links restore their endpoints before the search field
accepts edits. Existing route previews and map controls stay in the Hakuba shell.

Matched route screenshots and empty setup captures at 320 × 740, 393 × 852
and 1440 × 900 are saved locally in `.ux-evidence/endpoint-selection/`.
The deploy script stopped before uploading because this checkout has no
Vercel project link. A hosted preview still requires that link.
