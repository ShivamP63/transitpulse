import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { transit_realtime: T } = GtfsRealtimeBindings;
const now = Math.floor(Date.now() / 1000);

const feed = T.FeedMessage.encode(T.FeedMessage.create({
  header: { gtfsRealtimeVersion: '2.0', timestamp: now - 20 },
  entity: [
    { id: 'e1', tripUpdate: { trip: { tripId: '62010020', routeId: '134' }, vehicle: { id: '8123' }, stopTimeUpdate: [
      { stopSequence: 1, stopId: '9901', departure: { time: now + 300 } },
      { stopSequence: 2, stopId: 'C1', arrival: { time: now + 900 } },
      { stopSequence: 3, stopId: 'X', scheduleRelationship: 2 }, // NO_DATA
      { stopSequence: 4, stopId: '14766', arrival: { time: now + 1800 } },
    ] } },
    { id: 'e2', tripUpdate: { trip: { tripId: 'c', routeId: '85', scheduleRelationship: 3 }, stopTimeUpdate: [{ stopId: '9901', arrival: { time: now + 60 } }] } },
    { id: 'v1', vehicle: { trip: { tripId: '62010020', routeId: '134' }, vehicle: { id: '8123' }, position: { latitude: 43.79, longitude: -79.23, bearing: 180 }, timestamp: now - 10 } },
    { id: 'v2', vehicle: { vehicle: { id: '9999' }, position: { latitude: 43.794, longitude: -79.243 }, timestamp: now - 10 } }, // parked, no route
    { id: 'v3', vehicle: { trip: { routeId: '54' }, vehicle: { id: '1001' }, position: { latitude: 43.70, longitude: -79.40 }, timestamp: now - 10 } },
    { id: 'a1', alert: { headerText: { translation: [{ text: 'Detour on 134', language: 'en' }] }, informedEntity: [{ routeId: '134' }], activePeriod: [{ start: now - 100 }] } },
  ],
})).finish();

function call(handler: any, query: Record<string, string>) {
  let body = '';
  const res: any = { headers: {}, setHeader(k: string, v: string) { this.headers[k] = v; }, status() { return this; }, send(b: string) { body = b; } };
  return handler({ query }, res).then(() => ({ res, body: JSON.parse(body) }));
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(feed))));
});

describe('/api/arrivals', () => {
  it('returns live predictions for the requested stops, skipping cancelled trips and NO_DATA stops', async () => {
    const { body, res } = await call((await import('../api/arrivals')).default, { stops: '9901,14766' });
    expect(body.arrivals.map((a: any) => [a.stop, a.route])).toEqual([['9901', '134'], ['14766', '134']]);
    expect(body.trips['62010020'].stops.map((s: any) => s[0])).toEqual(['9901', 'C1', '14766']);
    expect(body.status.stale).toBe(false);
    expect(res.headers['Cache-Control']).toContain('s-maxage=15');
  });

  it('identifies itself to the TTC feed', async () => {
    await call((await import('../api/arrivals')).default, { stops: '9901' });
    const [url, opts] = (fetch as any).mock.calls[0];
    expect(url).toBe('https://gtfsrt.ttc.ca/trips/update?format=binary');
    expect(opts.headers['User-Agent']).toMatch(/^TransitPulse\//);
  });
});

describe('/api/vehicles', () => {
  it('drops out-of-service buses and filters by route or map area', async () => {
    const h = (await import('../api/vehicles')).default;
    expect((await call(h, {})).body.vehicles.map((v: any) => v.id)).toEqual(['8123', '1001']);
    expect((await call(h, { routes: '134' })).body.vehicles.map((v: any) => v.id)).toEqual(['8123']);
    expect((await call(h, { bbox: '43.75,-79.30,43.82,-79.20' })).body.vehicles.map((v: any) => v.id)).toEqual(['8123']);
  });
});

describe('/api/alerts', () => {
  it('returns active alerts for the requested routes', async () => {
    const h = (await import('../api/alerts')).default;
    expect((await call(h, { routes: '134' })).body.alerts[0]).toMatchObject({ header: 'Detour on 134', routes: ['134'] });
    expect((await call(h, { routes: '85' })).body.alerts).toHaveLength(0);
  });
});
