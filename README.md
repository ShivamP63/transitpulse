# TransitPulse

A TTC commute app for Scarborough that works as a website and installs on Android from Chrome.

- **Commute**: one tap for home → Walmart (Scarborough Centre) and back, using routes 134/134D, 130, 131, 132, 85 and 985, direct or with one transfer, timed with live TTC predictions.
- **Live map**: buses moving on a map, with route lines for your commute routes, or every TTC bus.
- **Search**: any TTC stop (by name or stop number) or route, with live next arrivals and favourites.
- **Plan**: A → B anywhere on the TTC with direct and one-transfer options.

## How it works

| Part | What it does |
| --- | --- |
| `scripts/build-gtfs.mjs` | At build time, downloads the TTC's static GTFS from Toronto Open Data and writes compact JSON to `public/data/` (stops, routes, stop patterns, timetables for the commute routes, route shapes). |
| `api/*.ts` | Vercel functions that read the TTC's official GTFS-Realtime feeds at `gtfsrt.ttc.ca` (trip updates, vehicle positions, alerts) and return small JSON responses, cached for 15 s. |
| `src/` | React + Vite app. The planner runs in the browser using the static data plus live predictions; it falls back to the timetable (clearly labelled) when no live prediction exists. |
| `public/sw.js`, `manifest.webmanifest` | Make it an installable app (Chrome → ⋮ → Add to Home screen → Install). |

The TTC moved its real-time feeds from `bustime.ttc.ca` to `gtfsrt.ttc.ca` in late 2026. The old host used stop and trip IDs that did not match the published timetable, which is why the earlier version showed no arrivals. The new feed's stop IDs match the timetable; trip IDs still don't, so the app matches live trips to route branches by the stops they serve.

## Local development

```bash
npm install
npm run data      # download TTC GTFS and build public/data (needs internet)
npm run dev       # app on http://localhost:5173 (API functions need `vercel dev`)
```

Use `GTFS_ZIP=/path/to/opendata_ttc_schedules.zip npm run data` to build from a local copy.

## Data and licence

Contains information licensed under the Open Government Licence – Toronto. TransitPulse is an independent personal project, not an official TTC or City of Toronto app. Map tiles © OpenStreetMap contributors © CARTO.
