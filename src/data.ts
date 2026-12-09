// Static TTC data (built from the official GTFS at deploy time) and lookups over it.

export type Stop = { id: string; name: string; lat: number; lon: number; routes: string[]; code?: string };
export type Route = { id: string; short: string; long: string; type: number; color: string; text: string };
export type Pattern = {
  i: number; // index
  r: string; // route id
  d: number; // direction id
  b: string; // branch label, e.g. "134D"
  dl: string; // North / South / East / West
  h: string; // towards ...
  s: string[]; // stop ids in order
  t: number[]; // typical tenths of a minute from first stop
  n: number; // trips per week (approx popularity)
  tb?: (number[] | null)[]; // offsets by 3-hour band (priority routes)
};
type Calendar = Record<string, { days: number[]; start: string; end: string; add: string[]; remove: string[] }>;
export type Schedule = { priority: string[]; calendar: Calendar; trips: Record<string, number[][]> };

export const PRIORITY = ['134', '130', '131', '132', '85', '985'];

export type Data = {
  stops: Stop[];
  stopById: Map<string, Stop>;
  routes: Route[];
  routeById: Map<string, Route>;
  patterns: Pattern[];
  patternsByStop: Map<string, [number, number][]>; // stop -> [patternIndex, positionInPattern]
  patternsByRoute: Map<string, Pattern[]>;
  schedule: Schedule;
  shapes: Record<string, [number, number][]>;
  meta: { builtAt: string; feedModified: string | null };
  grid: Map<string, Stop[]>;
};

let loading: Promise<Data> | null = null;
const getJson = (name: string) =>
  fetch(`/data/${name}`).then((r) => {
    if (!r.ok) throw new Error(`Could not load ${name}`);
    return r.json();
  });

const CELL = 0.005;
const cellKey = (lat: number, lon: number) => `${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`;

export function loadData(): Promise<Data> {
  if (loading) return loading;
  loading = (async () => {
    const [stopsRaw, routes, patternsRaw, schedule, shapes, meta] = await Promise.all([
      getJson('stops.json'), getJson('routes.json'), getJson('patterns.json'),
      getJson('schedule.json'), getJson('shapes.json'), getJson('meta.json'),
    ]);
    const stops: Stop[] = stopsRaw.map((s: any[]) => ({ id: s[0], name: s[1], lat: s[2], lon: s[3], routes: s[4] ? s[4].split(' ') : [], code: s[5] || undefined }));
    const stopById = new Map(stops.map((s) => [s.id, s]));
    const patterns: Pattern[] = patternsRaw.map((p: any, i: number) => ({ ...p, i }));
    const patternsByStop = new Map<string, [number, number][]>();
    const patternsByRoute = new Map<string, Pattern[]>();
    for (const p of patterns) {
      p.s.forEach((sid, k) => {
        let a = patternsByStop.get(sid);
        if (!a) patternsByStop.set(sid, (a = []));
        a.push([p.i, k]);
      });
      if (!patternsByRoute.has(p.r)) patternsByRoute.set(p.r, []);
      patternsByRoute.get(p.r)!.push(p);
    }
    const grid = new Map<string, Stop[]>();
    for (const s of stops) {
      const k = cellKey(s.lat, s.lon);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push(s);
    }
    return {
      stops, stopById, routes, routeById: new Map(routes.map((r: Route) => [r.id, r])),
      patterns, patternsByStop, patternsByRoute, schedule, shapes, meta, grid,
    };
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

// ---------- geometry ----------
export type Point = { lat: number; lon: number };
export function metres(a: Point, b: Point) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// Walking time in minutes; street routes are longer than straight lines, so pad the distance.
export const walkMin = (m: number) => (m * 1.3) / 75;

export function nearbyStops(data: Data, p: Point, radius: number, limit = 40): { stop: Stop; m: number }[] {
  const span = Math.ceil(radius / 400) + 1;
  const cy = Math.floor(p.lat / CELL), cx = Math.floor(p.lon / CELL);
  const out: { stop: Stop; m: number }[] = [];
  for (let y = cy - span; y <= cy + span; y++)
    for (let x = cx - span; x <= cx + span; x++)
      for (const s of data.grid.get(`${y}:${x}`) || []) {
        const m = metres(p, s);
        if (m <= radius) out.push({ stop: s, m });
      }
  return out.sort((a, b) => a.m - b.m).slice(0, limit);
}

// ---------- search ----------
const norm = (s: string) => s.toLowerCase().replace(/\bstn\b/g, 'station').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export function searchStops(data: Data, q: string, limit = 30): Stop[] {
  const query = norm(q);
  if (!query) return [];
  if (/^\d{3,6}$/.test(query)) {
    const exact = data.stops.filter((s) => s.id === query || s.code === query);
    if (exact.length) return exact;
  }
  const words = query.split(' ');
  const seen = new Map<string, Stop>(); // merge same-name stops? keep each platform, but rank
  const scored: { s: Stop; score: number }[] = [];
  for (const s of data.stops) {
    const n = norm(s.name);
    if (!words.every((w) => n.includes(w))) continue;
    const score = (n.startsWith(words[0]) ? 0 : 1) + n.length / 100 - s.routes.filter((r) => PRIORITY.includes(r)).length * 0.3;
    scored.push({ s, score });
  }
  scored.sort((a, b) => a.score - b.score);
  for (const { s } of scored) { if (!seen.has(s.id)) seen.set(s.id, s); if (seen.size >= limit) break; }
  return [...seen.values()];
}

export function searchRoutes(data: Data, q: string): Route[] {
  const query = norm(q);
  if (!query) return [];
  return data.routes
    .filter((r) => r.short.toLowerCase() === query || r.short.toLowerCase().startsWith(query) || norm(r.long).includes(query))
    .slice(0, 12);
}

// ---------- schedule ----------
const ymd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

function activeServices(schedule: Schedule, day: Date): Set<string> {
  const key = ymd(day);
  const dow = (day.getDay() + 6) % 7; // Monday = 0
  const out = new Set<string>();
  for (const [sid, c] of Object.entries(schedule.calendar)) {
    const inRange = (!c.start || c.start <= key) && (!c.end || key <= c.end);
    if ((inRange && c.days[dow] && !c.remove.includes(key)) || c.add.includes(key)) out.add(sid);
  }
  return out;
}

export type Departure = { time: number; pattern: Pattern; source: 'live' | 'scheduled'; trip?: string; stopIndex: number };

// Scheduled times (epoch seconds) when priority-route trips are at a stop, between `from` and `to`.
export function scheduledAt(data: Data, stopId: string, from: number, to: number): Departure[] {
  const out: Departure[] = [];
  const hits = data.patternsByStop.get(stopId) || [];
  const now = new Date(from * 1000);
  const days = [-1, 0].map((d) => { const x = new Date(now); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + d); return x; });
  for (const [pi, k] of hits) {
    const p = data.patterns[pi];
    const trips = data.schedule.trips[pi];
    if (!trips || k === p.s.length - 1) continue; // can't board at the last stop
    for (const day of days) {
      const svc = activeServices(data.schedule, day);
      const midnight = day.getTime() / 1000;
      for (const tr of trips) {
        const [sid, start, k0, k1] = tr;
        if (!svc.has(String(sid))) continue;
        if (k0 !== undefined && (k < k0 || k >= k1)) continue;
        const band = Math.min(8, Math.floor(start / 10800));
        const off = (p.tb?.[band] || p.t)[k] * 6;
        const time = midnight + start + off;
        if (time >= from && time <= to) out.push({ time, pattern: p, source: 'scheduled', stopIndex: k });
      }
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

export function offsetMin(p: Pattern, fromIdx: number, toIdx: number, atSec?: number) {
  let t = p.t;
  if (p.tb && atSec !== undefined) {
    const d = new Date(atSec * 1000);
    const band = Math.min(8, Math.floor((d.getHours() * 3600 + d.getMinutes() * 60) / 10800));
    t = p.tb[band] || p.t;
  }
  return (t[toIdx] - t[fromIdx]) / 10;
}

export function routeLabel(data: Data, routeId: string) {
  return data.routeById.get(routeId)?.short || routeId;
}
