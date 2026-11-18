# Narad as butler: the Office Floor

## The idea

Narad watches a set of services. The old shell made the observer hunt through eight tabs to find out which ones needed attention. The floor replaces that hunt with one picture: a roofless office floor where each app is a room. A light on the door tells you the room's state. One input bar at the bottom is the only way to speak to Narad.

The building is a reading aid, not a game. It carries status, location and scale. Nothing about it invents data: a room whose last health check is missing stays dark.

## What the observer does here

1. **See fleet health in one glance.** Eleven lights, four states. No clicking needed to know something is wrong.
2. **Triage one room.** Click a red or amber room. The side panel shows the exact endpoint, the raw plugin status, the last check time, response time, and the recent runs that touched it. That is enough to decide whether to ignore it or dig deeper.
3. **Act without switching tools.** Type `health`, `status`, `runs 5`, `needs-you` or `events 5` into the one command bar. Narad answers from the daemon API in the panel above the bar. Protected actions (`freeze`, `liftfreeze`, `revert`) are named but not executed here; they need a nonce and `CONFIRM` in Needs You.
4. **Go deeper when the light alone is not enough.** `machine` opens the Machine Room, the WebGL collider that shows the run pipeline as a six-station ring. It reads the same daemon state as the floor.

## Status semantics

| Light | Meaning | Source |
|---|---|---|
| green | Last health check reported `ok` | `plugin_results.health[].status` from the newest run |
| amber | `degraded`, `warning`, `maintenance` or `skipped` | same |
| red | `error`, `fail` or `down` | same |
| dark | No health check in the current 50-run snapshot | no data; never shown as healthy |

Lights update on a 15-second poll. The header shows `daemon live` with the state timestamp, or `daemon offline` when the API fails. On offline, the last known lights stay visible and are labelled as such.

## Room roster

The rooms are the health endpoints in `config/narad.yaml` (`plugins.health.config.endpoints`), not invented categories. Each room contains an endpoint, a desk label for its job, and a light. The side panel adds live values.

| Room | Endpoint checked | Job |
|---|---|---|
| Sampada | `sampada.vayalabs.in/` | Household finance OS |
| Bepara | `bepara.vayalabs.in/` | Billing frontend |
| Bepara API | `bepara.vayalabs.in/api/health` | Billing API Worker |
| Chitragupta | `chitragupta.vayalabs.in/` | GST accounting |
| Udhyam | `udhyam.vayalabs.in/` | Inventory |
| Sadhan | `sadhan.vayalabs.in/` | Career platform |
| Vishwakarma | `vishwakarma.vayalabs.in/` | Infra templates |
| Darpan | `darpan.vayalabs.in/` | DPDP console |
| Prayog | `prayog.vayalabs.in/` | Browser tools |
| Core API | `api.vayalabs.in/api/auth/ok` | Auth + PostgREST |
| Gatus | `gatus.vayalabs.in/` | Monitoring |

The corridor is Narad's own desk. It carries the `awaiting you` count from `/api/needs-you`; the text changes to `all clear` when there are no approvals.

## Why the Machine Room stays

The collider answers a different question from the floor. The floor says *which room is sick*. The Machine Room says *where a run is in the pipeline and what happened at each station*. It is a detail view, not a second dashboard.

The old collider mixed an authored particle simulation with real data. Browser inspection on 2026-11-17 showed nine simulated runs with IDs 41–49 in the scene while 35 of 50 real daemon runs were missing. The HUD read `[3,0,3,3,0,15]` where the daemon reported `[0,0,1,0,0,49]`. Worse, the simulation advanced real runs around the ring and incremented its own totals, so the visual and the data drifted apart every frame.

The fix removes the simulation. The scene now has one entry point, `sync(runs, totals, stationCounts)`, called by a 10-second poll of `/api/collider/state` and by SSE events from `/api/stream`. Station counts and totals come straight from the daemon; the scene never derives them from particle positions. SSE handlers read `run_id` from the event's top level, where the daemon emits it, instead of from `payload`. A `● live` / `● offline` indicator shows which state the scene is showing.

## Removed from the shell

- **Orb Companion** and **Topology Map**: neither read daemon data. They were animation with no signal.
- **Chat tab and `ChatInterface`**: its replies were five canned strings, including invented figures ("26 nodes", "1.2k msg/s").
- **Composer tab**, **node-details drawer** and the **duplicate `#chat-input`**: no remaining path used them.
- **The duplicate command input in the footer** was kept; the chat input was the one removed.

The two remaining secondary views, Needs You and Presence, read live daemon data and stay. The tab count drops from eight to five, and the default view is the floor.

## Known limits

- The floor does not show per-room historical trends. The state API returns a snapshot, not a time series. Add history when the daemon stores it.
- Command responses are read-only. Writing to the daemon from the shell needs a step-up flow that does not exist yet.
- `bepara-api` and `Core API` are health endpoints, not separate buildings; they sit in rooms because the config lists them as endpoints.
- Room position on the floor is fixed. It groups by row, not by importance. A red room is visible wherever it sits.

## Visual system (2026-11-18)

The shell now uses the Butler design system supplied in `designmd/`. Butler is an "AI OS for buildings", so its language fits the floor without translation. Terracotta `#c17f59` is the action colour; green `#3d6b4f` is reserved for the healthy light. Deep `#182130` is not used in the floor: the authored WebGL Machine Room supplies the only dark surface. Typography is Sora for display, Source Sans 3 for body and JetBrains Mono for telemetry; all three latin subsets are self-hosted under `web/shell/fonts/`. Spacing uses Butler's 4px scale, cards use 10px radius and its measured shadows, buttons are pill-shaped.

The old near-black/cyan/neon token set and the theme toggle were removed. There is one warm theme.

## Navigation

The sidebar is a 64px icon rail on desktop. It expands to 240px with labels on hover or keyboard focus and collapses on leave. Ctrl+Shift+K toggles it without a mouse. Phones keep the closed drawer with the hamburger control. The manual Collapse Sidebar button and Theme button are gone; they had no useful role once the rail auto-hides.

## Offline behaviour

If `/api/collider/state` fails, all 11 rooms still render dark and an explicit notice says the daemon is offline and the poll will retry. The plan is never blank. The 2026-11-18 preview 403 was a missing preview-environment secret, not an app failure: production had `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`, preview had none, so the origin proxy sent no service-token headers and Cloudflare Access returned 403. Secrets were added to the preview environment; a new preview deployment is required for them to bind.

## 3D floor (2026-11-18)

The flat SVG plan has been replaced by `web/shell/building/index.html`: an interactive, roofless 3D office floor built with Three.js, embedded in The Floor tab the same way the Collider is embedded in the Machine Room. It is driven by the same `/api/collider/state` health payload. Each room is a real piece of geometry — low partitions, a desk with monitor and keyboard, a chair, a plant and a status LED on a pedestal — with a floating label that pairs colour with the status word.

Interaction: drag to orbit, scroll to zoom, click a room to inspect it in the side panel, or use Orbit/Top/Focus camera modes. Render tiers are Low / Med / High / Ultra / **8K**; the 8K tier renders up to 7680 × 4320 and downsamples (measured 6912 × 4320 at 21 fps under software WebGL; a real GPU is far faster). Reduced motion disables the idle orbit and LED breathing. If the API fails, every light goes dark and the panel says the daemon is offline.

Per the anatomy skill this is a Hero-scale figure: one dense floor, all 11 rooms, ~200 purposeful parts. The Epic version would add multiple floors, moving people or run bunches travelling between rooms, per-room historical light strips, and an interior walkthrough camera. Those are not built.

The flat `OfficeFloor.js` component and `office-floor.css` were removed; the one still-used `.narad-reply` rule moved into `shell.css`.

## Sidebar fix

The rail now expands as a fixed overlay instead of changing the grid column, so the floor no longer reflows and jitters under the pointer. `.tab` is a real flex row, so the icon and its label share a baseline. Ctrl+Shift+K pins the rail open; hover and keyboard focus open it automatically.

## Office redesign (2026-11-18, second pass)

**Name and brand.** The product is called Narad. The wordmark and mark appear once, in the sidebar; the header carries only the current view name, its subtitle and live status. "Narad Shell" and "Architecture butler" were removed from visible copy. The butler is a figure in the scene, not a label.

**Rail.** The inner rail has a constant 240px width and is clipped to 64px when collapsed. Hover, keyboard focus or Ctrl+Shift+K reveals the clipped labels as a fixed overlay. Labels fade with opacity rather than `display`, so the sections measured at y=16, 81 and 359 stay at exactly those positions in both states. No vertical growth, no reflow.

**Realistic office.** The former all-white model now uses grey-blue carpet texture, cool blue-grey partitions with metal trim (raised so each app reads as its own room), walnut desks with dark metal frames, navy fabric chairs, warm pendant lamps with a point light per room, and potted plants. Status LEDs keep the four-state semantics.

**Shared core.** A distinct alcove holds five labelled service nodes — Auth/Data, Postgres, Redis, Tunnel and Monitor — plus Narad's reception desk and a small butler figure with a tray. The figure idles with a gentle bob and head turn. Rooms connect to Narad; Narad connects to the shared services. This is the one shared-resource layer in the layout.

**Data flow.** A `Flow: off/on` control reveals a faint ground grid, thin routes from each room to Narad and from Narad to each shared service, and slow moving packets along those routes. It is off by default so the resting view stays calm. The routes describe observation and storage paths the daemon actually uses; they do not imply invented inter-app dependencies.

**Conversation.** The footer command bar is gone. One floating bubble with Narad's avatar opens a compact dialog, expandable to a larger panel. It uses the same read-only command router and real daemon APIs. Ctrl+K opens it. The product name in the dialog is just Narad.

## Navigation cleanup (2026-11-18, third pass)

Two bugs were found in the tab component and fixed. `Tabs.setActiveTab` still added old Tailwind classes (`text-white`, `hover:text-white/80`), which made labels vanish on the warm light theme, and never toggled the `active` class, so the terracotta bar stayed on the first tab. It now toggles `active` and emits only on a real change (the shell calls back into it, which had caused recursion).

Presence and Settings were removed as tabs. Presence read real snapshot and SSE data but drew a second 3D constellation that duplicated the signal already in room detail and the Machine Room. Settings held only a lite-mode toggle made obsolete by render tiers and `prefers-reduced-motion`, a shortcut list now in Narad's `help`, and a version line. The shell has three views: The Floor, Machine Room, Needs You. `Presence.js` and its CSS were removed.
