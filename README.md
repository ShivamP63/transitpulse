<div align="center">

<img src="public/icons/icon-192.png" width="88" alt="TransitPulse icon" />

# TransitPulse

**Live TTC buses for a real Scarborough commute: when to leave, where to transfer, and where every bus is right now.**

[![CI](https://github.com/ShivamP63/transitpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/ShivamP63/transitpulse/actions/workflows/ci.yml)
[![Live app](https://img.shields.io/badge/live-transitpulse--umber.vercel.app-e11d2e)](https://transitpulse-umber.vercel.app)
![React](https://img.shields.io/badge/React_19-20232a?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000?logo=vercel)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[**Open the app →**](https://transitpulse-umber.vercel.app) &nbsp;·&nbsp; installs on Android from Chrome

<br />

<img src="docs/screenshots/commute.png" width="23%" alt="Commute screen" />
<img src="docs/screenshots/map.png" width="23%" alt="Live map" />
<img src="docs/screenshots/stop.png" width="23%" alt="Stop arrivals" />
<img src="docs/screenshots/plan.png" width="23%" alt="Trip planner" />

</div>

## What it does

| | |
|---|---|
| **Commute** | One tap for *Home → Work* or back (set both in Settings; they're saved only on your device). Plans on routes 134/134D, 130, 131, 132, 85 and 985, either direct or with one transfer, and tells you when to leave, which stop to board at and when you'll arrive. |
| **Live map** | Opens centred on you, with a pulsing location dot and every in-service bus around you. Buses glide along the road as new positions arrive. Scarborough Centre (and your home, once you set it) are pinned, and your commute routes are drawn as coloured lines. |
| **Search** | Any of the TTC's ~9,000 stops by name or stop number, or any route. You get live next arrivals grouped by branch and direction, plus favourites. |
| **Plan** | A → B anywhere on the TTC, from your location, a saved place or any stop, with direct and one-transfer options. |
| **Honest data** | Every time is labelled **Live** (a real-time TTC prediction) or **Timetable** (scheduled, no bus tracked yet). Nothing is made up. When the feed is down or delayed, the app says so. |
| **Installable** | It's a PWA: *Chrome → ⋮ → Add to Home screen → Install*. It gets its own icon, opens full screen, and the timetable data is cached for flaky connections. |

## How it works

```mermaid
flowchart LR
  subgraph Build["Build time (Vercel)"]
    ODT["Toronto Open Data<br/>TTC static GTFS (29 MB zip)"] --> B["scripts/build-gtfs.mjs"]
    B --> D["public/data/*.json<br/>stops · routes · patterns ·<br/>timetables · shapes (≈1.2 MB)"]
  end
  subgraph Edge["Runtime (Vercel Functions)"]
    RT["gtfsrt.ttc.ca<br/>GTFS-Realtime protobuf"] --> API["/api/arrivals<br/>/api/vehicles<br/>/api/alerts"]
  end
  D --> App["React PWA<br/>planner runs in the browser"]
  API -- "JSON, CDN-cached 15 s" --> App
```

1. **Static data, rebuilt on every deploy.** The build script downloads the TTC's official GTFS feed and turns 104k trips and 159 MB of `stop_times` into compact JSON. Trips are grouped into *stop patterns* (route + direction + stop sequence), with typical travel times between stops. Full timetables are kept only for the commute routes. This takes about 10 seconds.
2. **Live data through a thin API.** Three small TypeScript functions read the TTC's GTFS-Realtime protobuf feeds and return only what the app needs: predictions for the requested stops, or the vehicles inside the map's bounding box. Responses are cached at the CDN for 15 seconds, so the TTC feed is hit at most a few times a minute however many people use the app.
3. **Planning in the browser.** The planner finds stops within walking distance of both ends. It enumerates direct patterns and one-transfer pairs, where the transfer stops are up to 250 m apart, and ranks them by estimated time. It then times the best candidates with live predictions, using the bus's own predicted arrival at the transfer stop. Where there is no live prediction, it falls back to the timetable.

### Engineering notes

- **Realtime and static IDs that don't match.** The first version showed no arrivals at all. The TTC had moved its realtime feed from `bustime.ttc.ca` to `gtfsrt.ttc.ca`, and the old feed used stop IDs that didn't match the published timetable. The new feed's stop IDs match, but its **trip IDs still don't**, so the timetable can't be joined trip by trip.
- **Working out the branch from the stops.** Because trip IDs can't be joined, each live trip is matched to a branch (e.g. 134 vs **134D** via Centennial College) and a direction by comparing the stops it will serve against the known stop patterns. See `patternForTrip` in [`src/live.ts`](src/live.ts).
- **Mixing live and timetable times without double counting.** Live predictions come first. Timetable trips are only added after the last live bus on each branch, and for routes with no live bus in the next half hour. Times after midnight (`25:10:00`) and holiday service changes (`calendar_dates.txt`) are handled.
- **Courteous to the TTC's servers.** The feed's firewall rejects generic user agents, so the API identifies itself. It also serves the last good copy, marked as stale, for a few minutes if the feed drops.

## Tech stack

**Front end:** React 19, TypeScript, Vite, Leaflet with OpenStreetMap tiles, and a hand-written service worker and web manifest.
**Back end:** Vercel Functions (Node.js) using `gtfs-realtime-bindings`.
**Data:** TTC GTFS and GTFS-Realtime under the Open Government Licence – Toronto.
**Quality:** Vitest (19 tests across the GTFS build, timetable logic, branch matching, planner and API) and GitHub Actions CI, which also rebuilds against the live TTC timetable every week.

## Project structure

```
api/                    Vercel Functions: arrivals, vehicles, alerts (+ _lib/rt.ts feed reader)
scripts/build-gtfs.mjs  Static GTFS → compact JSON, run at build time
src/
  data.ts               Loading static data, search, nearby stops, timetable/calendar
  live.ts               Live API client, branch matching, live + timetable merge
  planner.ts            Direct and one-transfer trip planning
  views/                Commute, Map, Search, Stop, Route, Plan, Settings screens
tests/                  Vitest suites with a small TTC-shaped GTFS fixture
public/                 Manifest, service worker, icons
```

## Run it locally

```bash
npm install
npm run data        # download the TTC timetable and build public/data (needs internet)
npm run dev         # http://localhost:5173 (use `vercel dev` to run the /api functions too)
npm test            # unit tests
npm run build       # what Vercel runs: data + typecheck + production build
```

Use `GTFS_ZIP=path/to/opendata_ttc_schedules.zip npm run data` to build from a local copy of the feed.

## Roadmap

- Notifications: “leave now” alerts for a saved commute
- Subway and streetcar platforms in the planner
- Trips with two transfers for longer journeys across the city

## Data and licence

Code: [MIT](LICENSE). Contains information licensed under the [Open Government Licence – Toronto](https://open.toronto.ca/open-data-license/). Map data © OpenStreetMap contributors.
TransitPulse is an independent personal project. It is not an official TTC or City of Toronto app.
