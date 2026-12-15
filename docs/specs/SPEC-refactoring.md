# Behavior-preserving refactor

The goal is to make search, bus and trip code easier to change while preserving the
behavior of main at `81edccb`. This tidy pass follows the existing
[place search](SPEC-place-search.md), [bus](SPEC-bus-schedules.md) and
[web app](SPEC-web-app.md) specs. See the [plan](../../tasks/plan-refactoring.md)
for checks and the [task list](../../tasks/todo.md) for progress.

## Acceptance criteria

- Dates use the Hakuba day. Before the season the first day is available. During the
  season the earliest day is today. After the season the year-ahead fallback applies.
  The next morning action appears only for a valid 08:00 departure. Isolate test
  clocks and restore them after each test. Production date logic stays unchanged.
- Search keeps scores, match spans, distance values, tie order and limits. The input
  box still calls suggestions. Keep both public search endpoints and generated types.
  Only the unused private web package wrapper may disappear.
- Requests keep URLs, bodies, headers, defaults and response shapes. GET and route
  POST errors preserve status and code, including the HTTP fallback for malformed
  error bodies. Avatar errors still prefer detail.
- Bus arrival sort leaves untimed entries in their slots. Shortest walk counts both
  ends. Keep tie order, the night view, selection, button visibility, wording and
  accessible names across all resorts, one resort and place results.
- Closing route setup keeps the trip. Cancellation keeps the origin and clears the
  destination, stops and selected bus in one trip edit. Both reset
  map picking and restore focus on the next frame to Plan route or the trip header.
- Keep public exports used by callers, deep links, storage and map interactions stable.
  Compare fixed inputs and browser states before and after each affected pass.

## Separate work

Any framework or dependency upgrade, generated client replacement, state management
redesign, public contract change, data migration, or search or bus ranking change
requires its own proposal. Leave timetable data, evals and saved-data migrations alone.
