// Shared helpers for reading the TTC's official GTFS-Realtime feeds (https://gtfsrt.ttc.ca).
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';

const { transit_realtime } = GtfsRealtimeBindings;

export const FEEDS = {
  trips: 'https://gtfsrt.ttc.ca/trips/update?format=binary',
  vehicles: 'https://gtfsrt.ttc.ca/vehicles/position?format=binary',
  alerts: 'https://gtfsrt.ttc.ca/alerts/all?format=binary',
} as const;
export type FeedName = keyof typeof FEEDS;

// The TTC's firewall rejects generic user agents, so identify the app.
const UA = 'TransitPulse/1.0 (personal TTC commute app; +https://github.com/ShivamP63/transitpulse)';
const CACHE_MS = 15_000;
const STALE_AFTER_S = 180;

type Feed = InstanceType<typeof transit_realtime.FeedMessage>;
export type FeedStatus = { feed: FeedName; fetchedAt: string; feedTime: number | null; stale: boolean; error?: string };

const cache = new Map<FeedName, { at: number; feed: Feed | null; status: FeedStatus; pending?: Promise<void> }>();

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : typeof (v as any).toNumber === 'function' ? (v as any).toNumber() : Number(v as any);
  return Number.isFinite(n) && n > 0 ? n : null;
};

async function load(name: FeedName) {
  const now = Date.now();
  const status: FeedStatus = { feed: name, fetchedAt: new Date(now).toISOString(), feedTime: null, stale: false };
  try {
    const res = await fetch(FEEDS[name], { headers: { 'User-Agent': UA, Accept: 'application/x-protobuf' }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`TTC feed HTTP ${res.status}`);
    const feed = transit_realtime.FeedMessage.decode(new Uint8Array(await res.arrayBuffer()));
    status.feedTime = num(feed.header?.timestamp);
    status.stale = status.feedTime ? now / 1000 - status.feedTime > STALE_AFTER_S : false;
    cache.set(name, { at: now, feed, status });
  } catch (e: any) {
    status.error = e?.message || String(e);
    const prev = cache.get(name);
    // Keep serving the last good copy for a few minutes, clearly marked.
    if (prev?.feed && now - prev.at < 5 * 60_000) cache.set(name, { ...prev, status: { ...prev.status, error: status.error, stale: true } });
    else cache.set(name, { at: now, feed: null, status });
  }
}

export async function getFeed(name: FeedName): Promise<{ feed: Feed | null; status: FeedStatus }> {
  const c = cache.get(name);
  if (!c || Date.now() - c.at > CACHE_MS) {
    if (c?.pending) await c.pending;
    else {
      const p = load(name);
      if (c) c.pending = p;
      await p;
    }
  }
  const r = cache.get(name)!;
  return { feed: r.feed, status: r.status };
}

export function eventTime(e: any): number | null {
  return num(e?.time);
}

export function json(res: any, body: unknown, maxAge = 15) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge}`);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.status(200).send(JSON.stringify(body));
}

export const list = (v: unknown): string[] =>
  String(Array.isArray(v) ? v.join(',') : v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 60);
