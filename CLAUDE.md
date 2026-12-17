# Strength, speed & quickness tracker

A mobile-first workout logger for a 6-day split: three lower-body/hip days (Mon strength, Wed speed & power, Fri quickness & hips) with upper-body days between (Tue, Thu, Sat). Sunday is rest. The user logs weight and reps for every set.

It's an installable PWA built with plain HTML, CSS and vanilla JS (one ES module). There's no build step, but it has to be served over http(s): `fetch('program.json')` and the service worker don't work from `file://`.

## Files

- `index.html`: page shell (session header with the date and week pickers, day strip, bottom tabs, rest timer).
- `program.json`: the whole program. Edit exercises here, not in code.
- `js/app.js`: all app logic.
- `css/app.css`: tokens and styles.
- `sw.js`: offline cache. **Bump `VERSION` and update `SHELL` whenever you add or rename a file.**
- `manifest.webmanifest`, `icons/`: install metadata. The PNG icons are rendered from `icons/icon.svg`.
- `fonts/`: IBM Plex Sans and Plex Serif (OFL, license included), served locally so the app works offline.

## program.json

```json
{ "name": "...", "cycleWeeks": 4, "deloadWeek": 4,
  "equipment": { "bars": { "barbell": 45, "trapbar": 55, "ezbar": 25 }, "plates": [45, 35, 25, 10, 5, 2.5],
                 "step": { "lowerBarbell": 10, "default": 5 } },
  "rules": [{ "title": "Order", "text": "..." }],
  "rest": { "day": "sun", "label": "Sun", "name": "Rest", "note": "..." },
  "days": [{ "key": "mon", "label": "Mon", "name": "Lower A", "focus": "Max strength", "type": "lower",
             "exercises": [{ "name": "Back Squat", "target": "4×4-6", "rest": "3 min", "equipment": "barbell", "cue": "...", "bodyweight": false, "id": "optional" }] }] }
```

- `type` is `lower` or `upper`. It picks the weight step for suggestions and the color in charts and the plan (gold for lower, blue for upper).
- `equipment` is one of `barbell`, `trapbar`, `ezbar` (these three get plate math, using `bars` and `plates`), `dumbbell` (the weight reads "lb each"), `added` (weighted pull-ups and dips: "lb added"), `cable`, `machine`, `bodyweight` or `other`.
- `step` is how much the suggestion adds once every set hits the top of the range. `lowerBarbell` applies to barbell and trap bar lifts on lower days, and `default` to everything else.
- `bodyweight: true` hides the weight field, so only reps are logged.
- `target` is `<sets>×<reps>`, using the × sign. `parseInt` reads the set count, and the part after × fills the reps placeholder.
- `rest` is text like `90 s`, `2 min` or `2–3 min` (with an en dash). `restSec()` turns it into timer seconds.
- An exercise's history key is `id`, or a slug of `name` when there's no `id`. **To rename an exercise without losing its history, set `id` to the old slug** (for example `"id": "back-squat"`).
- `loadProgram()` turns this into the internal `DAYS` shape: `{k, d, n, f, type, ex:[{id, n, t, r, c, bw}]}`.

## Code (js/app.js)

- **State:** `S` holds the current view, day, date, `sessions` (keyed by session id), `settings`, the storage mode, save bookkeeping (`dirty`, `pend`, `chain`, `timers`), the chart `table` toggles, and the editor state: `open` (the exercise whose editor shows; `''` means all closed and `null` means pick the next unfinished one), `cur` (the set being edited per exercise) and `draft` (stepped or typed values that aren't logged yet).
- **Session record** (one per workout):
  ```json
  {"sid":"2026-12-17_mon","kind":"session","date":"2026-12-17","day":"mon","week":1,
   "sets":{"back-squat":[{"w":225,"r":5,"d":true}]},"notes":"","t":1797480000000}
  ```
  `w` is the weight in lb, `r` is reps and `d` means the set is done.
- **Settings record:** `{"kind":"settings","start":"YYYY-MM-DD"}` is the Monday of program week 1. `weekOf(date)` works out the cycle week from it. In the deload week, `nsets()` drops one set (minimum 2).
- **Views:** `go(view)` switches `renderLog`, `renderHist`, `renderProg` and `renderPlan`. Events are delegated on each section. The log view isn't re-rendered while an input has focus.
- **Today view:** the day's exercises form a numbered ledger. One row at a time opens into a set editor with ±5 lb and ±1 rep steppers. **Log set** saves the set, starts the rest timer and moves to the next set; after the last set it opens the next unfinished exercise. Tapping a logged set loads it back into the editor so you can update it or mark it not done.
- **Suggestions:** `suggest(e, week)` reads last session's working sets against the target range. If every set hit the top, it adds `step`. If any set missed the bottom, it repeats the weight. In the deload week it takes about 90%, and right after a deload it goes a step above the last pre-deload weight. It only fills the editor; what you type wins.
- **Plate math:** `plateMath` works out greedy plates per side from `bars` and `plates`, and `plateSvg` draws them. This drawing is the one bold element on the page.
- **History:** an 8-week by 6-day consistency grid. Each cell is shaded on one gold ramp (`--q1`…`--q4`) by the share of planned sets done, and a tap opens that session. A session list sits below it.
- **Progress:** three figures, then an estimated-1RM line chart (filled dots mark a new best), a rep-records table (`repRecords`, the heaviest weight for at least N reps) and stacked weekly volume split into lower and upper days. The charts are hand-drawn SVGs, and `hover()` gives them a tooltip for touch and mouse. Each chart has a table view. Chart colors are `--c-lower` and `--c-upper`, validated on `--surface`.
- **Rest timer:** `startTimer(sec, label)`/`tick` drive the bar docked above the tabs, which also says what's next. When it ends it beeps through WebAudio, vibrates on Android, and hides itself after a minute.
- **Derived stats:** `lastFor`, `bestBefore` (PR flag), `vol`, `done` and `e1rm` (Epley, reps capped at 12).

## Storage

`connect()` tries `window.claude.use("db")`, which exists only when the page runs as a claude.ai artifact. Otherwise it uses `localStorage` under the key `ssq-log` (`loadLocal`/`saveLocal`). The installed PWA always uses localStorage, so data stays on that one phone. `navigator.storage.persist()` asks the browser not to evict it. Saves are debounced to 500 ms per session (`queueSave` → `write`).

To add a backend (for example Supabase, Firebase or an API on Railway), replace `connect`, `write`, `loadLocal` and `saveLocal` with one storage module, and keep the session and settings shapes above.

## Look

It uses the Sovereign theme: gold `--gold` (#c9a45c) on a charcoal desk (#0f1115 page, #171a20 surfaces). Plex Serif sets titles and every number (weights, reps, counts), and Plex Sans sets everything else. Panels are flat, set apart by hairlines rather than shadows, with 10 px and 6 px radii and no glows. It's dark only. Labels are in sentence case. Keep the plate drawing the only loud element.

## Conventions

- Keep it working on a 360–420 px phone screen: 44 px tap targets and 16 px inputs so iOS doesn't zoom. Leave room for the safe areas (`--safe-t`, `--safe-b`).
- Escape every stored value and every program.json string before putting it into HTML (`esc()`).
- Dates are local `YYYY-MM-DD` strings. Use `parse()` and `ymd()`, never `toISOString()`.
- Use sentence case in UI copy, plain verbs, and no em dashes.

## Ideas for next steps

1. An in-app editor that writes program.json changes to storage.
2. A backend and login so data syncs across devices.
3. CSV import to match the CSV export (History tab), plus JSON backup and restore. This matters more now that the log lives on one phone.
4. Weekly volume per muscle group (it needs a `muscle` field per exercise in program.json).
5. A plate inventory setting, for gyms without 35s or 2.5s.
