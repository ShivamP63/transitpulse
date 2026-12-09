// Builds compact JSON data for the app from the TTC's official static GTFS.
// Runs at Vercel build time (see package.json "build"). Output: public/data/*.json
//
// Set GTFS_ZIP=/path/to/file.zip to build from a local copy instead of downloading.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';

const OUT = process.env.GTFS_OUT ? new URL(`file://${process.env.GTFS_OUT.replace(/\/?$/, '/')}`) : new URL('../public/data/', import.meta.url);
const PACKAGE_API =
  'https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=ttc-routes-and-schedules';
const FALLBACK_URL =
  'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7795b45e-e65a-4465-81fc-c36b9dfff169/resource/cfb6b2b8-6191-41e3-bda1-b175c51148cb/download/opendata_ttc_schedules.zip';

// Routes that get full timetables (used when no live prediction exists) and route shapes.
export const PRIORITY = ['134', '130', '131', '132', '85', '985'];

const log = (...a) => console.log('[gtfs]', ...a);

async function getZip() {
  if (process.env.GTFS_ZIP) return { bytes: readFileSync(process.env.GTFS_ZIP), modified: 'local' };
  let url = FALLBACK_URL;
  let modified = null;
  try {
    const res = await fetch(PACKAGE_API, { signal: AbortSignal.timeout(30000) });
    const pkg = await res.json();
    const r = pkg.result.resources.find((x) => String(x.format).toUpperCase() === 'ZIP') || pkg.result.resources[0];
    if (r?.url) url = r.url;
    modified = r?.last_modified || null;
  } catch (e) {
    log('package lookup failed, using fallback URL:', e.message);
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      log('downloading', url, `(attempt ${attempt})`);
      const res = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { bytes: new Uint8Array(await res.arrayBuffer()), modified };
    } catch (e) {
      log('download failed:', e.message);
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

// Minimal CSV reader. TTC files only quote a few text fields; handle quotes correctly anyway.
function parseLine(line) {
  if (line.indexOf('"') === -1) return line.split(',');
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function* rows(text) {
  let start = 0;
  let header = null;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    let line = text.slice(start, end);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    start = end + 1;
    if (!line) continue;
    if (!header) {
      header = parseLine(line.replace(/^﻿/, ''));
      yield { header };
      continue;
    }
    yield parseLine(line);
  }
}

function table(text, cb) {
  let idx = null;
  for (const r of rows(text)) {
    if (r.header) { idx = Object.fromEntries(r.header.map((h, i) => [h.trim(), i])); continue; }
    cb(r, idx);
  }
}

const secs = (t) => {
  const [h, m, s] = t.split(':').map(Number);
  return h * 3600 + m * 60 + (s || 0);
};

// Douglas-Peucker on [lat, lon] pairs, tolerance in degrees.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ay, ax] = pts[a], [by, bx] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (pts[i][1] - ax) - dx * (pts[i][0] - ay)) / len;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const median = (arr) => {
  const s = [...arr].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

async function main() {
  const t0 = Date.now();
  const { bytes, modified } = await getZip();
  log(`zip ${(bytes.length / 1e6).toFixed(1)} MB`);
  const files = unzipSync(bytes, { filter: (f) => /^(routes|trips|stops|stop_times|calendar|calendar_dates|shapes)\.txt$/.test(f.name) });
  const txt = (name) => (files[name] ? strFromU8(files[name]) : '');

  // Routes
  const routes = [];
  table(txt('routes.txt'), (r, i) => {
    routes.push({
      id: r[i.route_id],
      short: r[i.route_short_name] || r[i.route_id],
      long: r[i.route_long_name] || '',
      type: Number(r[i.route_type] || 3),
      color: r[i.route_color] || '',
      text: r[i.route_text_color] || '',
    });
  });
  const routeById = new Map(routes.map((r) => [r.id, r]));

  // Trips
  const trips = new Map(); // trip_id -> {route, service, dir, headsign, shape}
  table(txt('trips.txt'), (r, i) => {
    trips.set(r[i.trip_id], {
      route: r[i.route_id], service: r[i.service_id], dir: Number(r[i.direction_id] || 0),
      headsign: r[i.trip_headsign] || '', shape: r[i.shape_id] || '',
    });
  });
  log(`${routes.length} routes, ${trips.size} trips`);

  // Stops
  const stops = new Map();
  table(txt('stops.txt'), (r, i) => {
    const lt = Number(r[i.location_type] || 0);
    if (lt !== 0) return;
    stops.set(r[i.stop_id], {
      id: r[i.stop_id], code: r[i.stop_code] || '', name: r[i.stop_name],
      lat: Number(r[i.stop_lat]), lon: Number(r[i.stop_lon]), routes: new Set(),
    });
  });

  // Stop times: collect each trip's ordered stops and times.
  const tripStops = new Map(); // trip_id -> [[seq, stop_id, sec], ...]
  table(txt('stop_times.txt'), (r, i) => {
    const tid = r[i.trip_id];
    const t = r[i.arrival_time] || r[i.departure_time];
    if (!t) return;
    let arr = tripStops.get(tid);
    if (!arr) tripStops.set(tid, (arr = []));
    arr.push([Number(r[i.stop_sequence]), r[i.stop_id], secs(t)]);
  });
  log(`stop_times parsed for ${tripStops.size} trips`);

  // Group trips into patterns (same route, direction and stop sequence).
  const patterns = new Map(); // key -> {route, dir, stops, trips: [tid], headsigns: Map}
  for (const [tid, list] of tripStops) {
    const trip = trips.get(tid);
    if (!trip) continue;
    list.sort((a, b) => a[0] - b[0]);
    const ids = list.map((x) => x[1]);
    for (const sid of ids) stops.get(sid)?.routes.add(trip.route);
    const key = `${trip.route}|${trip.dir}|${ids.join(' ')}`;
    let p = patterns.get(key);
    if (!p) patterns.set(key, (p = { route: trip.route, dir: trip.dir, stops: ids, trips: [], headsigns: new Map() }));
    p.trips.push(tid);
    p.headsigns.set(trip.headsign, (p.headsigns.get(trip.headsign) || 0) + 1);
  }

  // Keep the meaningful patterns per route + direction; fold rare variants into a containing pattern.
  const byRouteDir = new Map();
  for (const p of patterns.values()) {
    const k = `${p.route}|${p.dir}`;
    if (!byRouteDir.has(k)) byRouteDir.set(k, []);
    byRouteDir.get(k).push(p);
  }
  const kept = [];
  for (const list of byRouteDir.values()) {
    list.sort((a, b) => b.trips.length - a.trips.length);
    const total = list.reduce((s, p) => s + p.trips.length, 0);
    const keepers = [];
    for (const p of list) {
      if (keepers.length === 0 || (p.trips.length >= Math.max(3, total * 0.03) && keepers.length < 10)) keepers.push(p);
      else {
        // fold into a keeper that contains this pattern's stops in order
        const host = keepers.find((k) => {
          let j = 0;
          for (const s of k.stops) if (s === p.stops[j]) j++;
          return j === p.stops.length;
        });
        if (host) (host.folded ||= []).push(p);
      }
    }
    kept.push(...keepers);
  }

  const outPatterns = [];
  const schedule = {}; // pattern index -> [[serviceIdx, startSecAtFirstStopOfPattern], ...]
  const services = new Map();
  const serviceIdx = (sid) => { if (!services.has(sid)) services.set(sid, services.size); return services.get(sid); };
  const shapes = {};

  for (const p of kept) {
    const pi = outPatterns.length;
    const headsign = [...p.headsigns.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const branch = (headsign.match(/-\s*(\d+[A-Z]?)\b/) || [])[1] || routeById.get(p.route)?.short || p.route;
    const dirLabel = (headsign.match(/^(North|South|East|West)/i) || [])[1] || '';
    const towards = (headsign.match(/towards (.+)$/i) || [])[1] || headsign;

    // Typical travel offsets (seconds from first stop), median over trips, per 3-hour band.
    const offsetsAll = p.stops.map(() => []);
    const bands = Array.from({ length: 9 }, () => p.stops.map(() => []));
    for (const tid of p.trips) {
      const list = tripStops.get(tid);
      const start = list[0][2];
      const band = Math.min(8, Math.floor(start / 10800));
      list.forEach((x, k) => { offsetsAll[k].push(x[2] - start); bands[band][k].push(x[2] - start); });
    }
    const t = offsetsAll.map((a) => Math.round(median(a) / 6)); // tenths of a minute
    const pat = { r: p.route, d: p.dir, b: branch, dl: dirLabel, h: towards, s: p.stops, t, n: p.trips.length };

    if (PRIORITY.includes(p.route)) {
      pat.tb = bands.map((band) => (band[0].length ? band.map((a) => Math.round(median(a) / 6)) : null));
      // Each entry: [serviceIdx, secondsAtPatternStart(, firstServedStopIndex, lastServedStopIndex)]
      const sched = [];
      for (const tid of p.trips) sched.push([serviceIdx(trips.get(tid).service), tripStops.get(tid)[0][2]]);
      for (const f of p.folded || []) {
        const k0 = p.stops.indexOf(f.stops[0]);
        const k1 = p.stops.lastIndexOf(f.stops[f.stops.length - 1]);
        for (const tid of f.trips) {
          const list = tripStops.get(tid);
          sched.push([serviceIdx(trips.get(tid).service), list[0][2] - t[k0] * 6, k0, k1]);
        }
      }
      sched.sort((a, b) => a[1] - b[1]);
      schedule[pi] = sched;
      const shapeId = trips.get(p.trips[0]).shape;
      if (shapeId) shapes[pi] = shapeId;
    }
    outPatterns.push(pat);
  }
  log(`${patterns.size} raw patterns -> ${outPatterns.length} kept`);

  // Shapes for priority patterns
  const wanted = new Set(Object.values(shapes));
  const shapePts = new Map();
  if (wanted.size) {
    table(txt('shapes.txt'), (r, i) => {
      const id = r[i.shape_id];
      if (!wanted.has(id)) return;
      let a = shapePts.get(id);
      if (!a) shapePts.set(id, (a = []));
      a.push([Number(r[i.shape_pt_sequence]), Number(r[i.shape_pt_lat]), Number(r[i.shape_pt_lon])]);
    });
  }
  const outShapes = {};
  for (const [pi, sid] of Object.entries(shapes)) {
    const pts = (shapePts.get(sid) || []).sort((a, b) => a[0] - b[0]).map((x) => [x[1], x[2]]);
    outShapes[pi] = simplify(pts, 0.00004).map(([la, lo]) => [+la.toFixed(5), +lo.toFixed(5)]);
  }

  // Calendar for the services used in schedules.
  const calendar = {};
  table(txt('calendar.txt'), (r, i) => {
    const sid = r[i.service_id];
    if (!services.has(sid)) return;
    const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => r[i[d]] === '1' ? 1 : 0);
    calendar[services.get(sid)] = { days, start: r[i.start_date], end: r[i.end_date], add: [], remove: [] };
  });
  table(txt('calendar_dates.txt'), (r, i) => {
    const sid = r[i.service_id];
    if (!services.has(sid)) return;
    const idx = services.get(sid);
    calendar[idx] ||= { days: [0, 0, 0, 0, 0, 0, 0], start: '', end: '', add: [], remove: [] };
    (r[i.exception_type] === '1' ? calendar[idx].add : calendar[idx].remove).push(r[i.date]);
  });

  // Stops actually served
  const outStops = [...stops.values()]
    .filter((s) => s.routes.size)
    .map((s) => [s.id, s.name, +s.lat.toFixed(6), +s.lon.toFixed(6), [...s.routes].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(' '), s.code !== s.id ? s.code : '']);

  mkdirSync(OUT, { recursive: true });
  const write = (name, data) => {
    const s = JSON.stringify(data);
    writeFileSync(new URL(name, OUT), s);
    log(`${name}: ${(s.length / 1024).toFixed(0)} KB`);
  };
  write('routes.json', routes.sort((a, b) => a.short.localeCompare(b.short, 'en', { numeric: true })));
  write('stops.json', outStops);
  write('patterns.json', outPatterns);
  write('schedule.json', { priority: PRIORITY, calendar, trips: schedule });
  write('shapes.json', outShapes);
  write('meta.json', { builtAt: new Date().toISOString(), feedModified: modified, source: 'TTC Routes and Schedules, Toronto Open Data (Open Government Licence – Toronto)' });
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((e) => {
  console.error('[gtfs] FAILED:', e);
  // If data from a previous build exists locally, keep going; otherwise fail the build loudly.
  if (existsSync(new URL('patterns.json', OUT))) { console.error('[gtfs] using existing data'); process.exit(0); }
  process.exit(1);
});
