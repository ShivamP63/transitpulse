import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Data } from '../src/data';
import { ArrivalsResponse, clearLiveCache, departuresAt, patternForTrip } from '../src/live';
import { plan } from '../src/planner';
import { buildFixtureData, loadFixtureData } from './fixture';

let data: Data;
beforeAll(async () => { data = await loadFixtureData(buildFixtureData()); });
afterEach(() => { vi.unstubAllGlobals(); clearLiveCache(); });

const HOME = { lat: 43.7981, lon: -79.2281 };
const STC = { lat: 43.7745, lon: -79.258 };
const NUGGET = { lat: 43.78, lon: -79.25 };
const SHEPPARD_MARKHAM = { lat: 43.8, lon: -79.21 };
// Wednesday 9 Dec 2026, 08:01 local
const NOW = new Date(2026, 11, 9, 8, 1).getTime() / 1000;

function live(arrivals: [string, string, string, number][]): ArrivalsResponse {
  const trips: ArrivalsResponse['trips'] = {};
  for (const [trip, route, stop, time] of arrivals) {
    trips[trip] ||= { route, stops: [] };
    trips[trip].stops.push([stop, time]);
  }
  return {
    status: { feed: 'trips', fetchedAt: '', feedTime: NOW, stale: false },
    now: NOW,
    arrivals: arrivals.map(([trip, route, stop, time]) => ({ trip, route, stop, time })),
    trips,
  };
}
const serve = (body: ArrivalsResponse) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))));

describe('matching live trips to branches', () => {
  it('recognises a live 134 trip as the 134D southbound pattern from the stops it serves', () => {
    const m = patternForTrip(data, '134', [['4701', NOW + 300], ['C1', NOW + 660], ['C2', NOW + 1140]], '4701');
    expect(m?.p.b).toBe('134D');
    expect(m?.p.dl).toBe('South');
    expect(m?.k).toBe(0);
  });

  it('shows live buses first and only fills in timetable trips after them', () => {
    const l = live([['L1', '134', '4701', NOW + 360], ['L1', '134', 'C1', NOW + 720]]);
    const deps = departuresAt(data, l, '4701', NOW, NOW + 3600);
    expect(deps[0]).toMatchObject({ source: 'live', time: NOW + 360 });
    expect(deps.slice(1).every((d) => d.source === 'scheduled' && d.time > NOW + 360 + 120)).toBe(true);
  });
});

describe('trip planner', () => {
  it('plans a direct 134D from home to Scarborough Centre using the live prediction', async () => {
    serve(live([['L1', '134', '4701', NOW + 360], ['L1', '134', 'C1', NOW + 720], ['L1', '134', '14766', NOW + 1800]]));
    const r = await plan(data, HOME, STC, { maxWalk: 600, now: NOW });
    const first = r.journeys[0];
    expect(first.legs).toHaveLength(1);
    expect(first.legs[0]).toMatchObject({ route: '134', branch: '134D', from: '4701', to: '14766', source: 'live', arrLive: true });
    expect(first.arriveAt).toBeGreaterThan(NOW + 1800);
  });

  it('falls back to the timetable when there is no live data', async () => {
    serve(live([]));
    const r = await plan(data, HOME, STC, { maxWalk: 600, now: NOW });
    expect(r.journeys.length).toBeGreaterThan(0);
    expect(r.journeys.every((j) => j.legs.every((l) => l.source === 'scheduled'))).toBe(true);
  });

  it('finds a one-transfer trip (85 then 131) when no single bus goes there', async () => {
    serve(live([]));
    const r = await plan(data, SHEPPARD_MARKHAM, NUGGET, { maxWalk: 400, now: NOW });
    const t = r.journeys.find((j) => j.legs.length === 2)!;
    expect(t.legs.map((l) => l.route)).toEqual(['85', '131']);
    expect(t.legs[1].dep).toBeGreaterThanOrEqual(t.legs[0].arr + 60);
  });

  it('respects the "my routes only" filter', async () => {
    serve(live([]));
    const r = await plan(data, SHEPPARD_MARKHAM, NUGGET, { maxWalk: 400, now: NOW, routes: ['134'] });
    expect(r.journeys).toHaveLength(0);
  });

  it('says when no stop is within walking distance', async () => {
    const r = await plan(data, { lat: 43.65, lon: -79.38 }, STC, { maxWalk: 600, now: NOW });
    expect(r.noStopsNear).toBe('from');
  });
});
