// Live TTC data from our /api functions (which read the TTC's official GTFS-Realtime feeds).
import { Data, Departure, Pattern, scheduledAt } from './data';

export type FeedStatus = { feed: string; fetchedAt: string; feedTime: number | null; stale: boolean; error?: string };
export type LiveArrival = { stop: string; route: string; trip: string; time: number; vehicle?: string };
export type LiveTrips = Record<string, { route: string; stops: [string, number][] }>;
export type ArrivalsResponse = { status: FeedStatus; now: number; arrivals: LiveArrival[]; trips: LiveTrips };
export type Vehicle = { id: string; label?: string; route: string; trip?: string; lat: number; lon: number; bearing?: number; time: number | null; stop?: string };
export type Alert = { id: string; header: string; description: string; routes: string[]; stops: string[] };

const cache = new Map<string, { at: number; data: ArrivalsResponse }>();
export const clearLiveCache = () => cache.clear();

export async function fetchArrivals(stopIds: string[], maxAgeMs = 15000): Promise<ArrivalsResponse> {
  const ids = [...new Set(stopIds)].sort();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  const parts = await Promise.all(
    chunks.map(async (chunk) => {
      const key = chunk.join(',');
      const c = cache.get(key);
      if (c && Date.now() - c.at < maxAgeMs) return c.data;
      const res = await fetch(`/api/arrivals?stops=${encodeURIComponent(key)}`);
      if (!res.ok) throw new Error(`Live data request failed (${res.status})`);
      const data = (await res.json()) as ArrivalsResponse;
      cache.set(key, { at: Date.now(), data });
      return data;
    }),
  );
  if (!parts.length) return { status: { feed: 'trips', fetchedAt: new Date().toISOString(), feedTime: null, stale: false }, now: Date.now() / 1000, arrivals: [], trips: {} };
  return {
    status: parts[0].status,
    now: parts[0].now,
    arrivals: parts.flatMap((p) => p.arrivals).sort((a, b) => a.time - b.time),
    trips: Object.assign({}, ...parts.map((p) => p.trips)),
  };
}

export async function fetchVehicles(routes?: string[], bbox?: [number, number, number, number]): Promise<{ status: FeedStatus; vehicles: Vehicle[] }> {
  const params = new URLSearchParams();
  if (routes?.length) params.set('routes', routes.join(','));
  if (bbox) params.set('bbox', bbox.map((x) => x.toFixed(4)).join(','));
  const q = params.toString() ? `?${params}` : '';
  const res = await fetch(`/api/vehicles${q}`);
  if (!res.ok) throw new Error(`Vehicle request failed (${res.status})`);
  return res.json();
}

export async function fetchAlerts(routes?: string[]): Promise<{ status: FeedStatus; alerts: Alert[] }> {
  const q = routes?.length ? `?routes=${encodeURIComponent(routes.join(','))}` : '';
  const res = await fetch(`/api/alerts${q}`);
  if (!res.ok) throw new Error(`Alert request failed (${res.status})`);
  return res.json();
}

// Work out which pattern (branch + direction) a live trip is running, from the stops it will serve.
export function patternForTrip(data: Data, route: string, stops: [string, number][], boardStop: string): { p: Pattern; k: number } | null {
  const after = stops.slice(stops.findIndex((s) => s[0] === boardStop) + 1).map((s) => s[0]);
  let best: { p: Pattern; k: number; score: number } | null = null;
  for (const p of data.patternsByRoute.get(route) || []) {
    const k = p.s.indexOf(boardStop);
    if (k < 0 || k === p.s.length - 1) continue;
    let j = k + 1, hits = 0;
    for (const sid of after) {
      const at = p.s.indexOf(sid, j);
      if (at >= 0) { hits++; j = at + 1; }
    }
    if (after.length && hits === 0) continue;
    const score = hits * 1000 + Math.min(p.n, 999) - (after.length - hits) * 500;
    if (!best || score > best.score) best = { p, k, score };
  }
  return best ? { p: best.p, k: best.k } : null;
}

// Departures at a stop: live predictions first, then (for priority routes) the timetable beyond them.
export function departuresAt(data: Data, live: ArrivalsResponse | null, stopId: string, from: number, to: number): Departure[] {
  const out: Departure[] = [];
  const lastLive = new Map<number, number>(); // pattern -> last live time
  for (const a of live?.arrivals || []) {
    if (a.stop !== stopId || a.time < from || a.time > to) continue;
    const trip = live!.trips[a.trip];
    const m = trip ? patternForTrip(data, a.route, trip.stops, stopId) : null;
    if (!m) continue;
    out.push({ time: a.time, pattern: m.p, source: 'live', trip: a.trip, stopIndex: m.k });
    lastLive.set(m.p.i, Math.max(lastLive.get(m.p.i) || 0, a.time));
  }
  const liveRoutes = new Set(out.map((d) => d.pattern.r));
  const liveOk = !!live && !live.status.error && !live.status.stale;
  for (const d of scheduledAt(data, stopId, from, to)) {
    // When live data is working, the live list already covers the next trips; only add timetable
    // trips after the last live one for that branch (or for routes with no live trips at all).
    const last = lastLive.get(d.pattern.i);
    if (liveOk && last !== undefined && d.time <= last + 120) continue;
    if (liveOk && last === undefined && liveRoutes.has(d.pattern.r) && d.time < from + 1800) continue;
    out.push(d);
  }
  return out.sort((a, b) => a.time - b.time);
}

export function liveAlightTime(live: ArrivalsResponse | null, trip: string | undefined, stopId: string): number | null {
  if (!live || !trip) return null;
  const t = live.trips[trip]?.stops.find((s) => s[0] === stopId);
  return t ? t[1] : null;
}
