import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Data, nearbyStops, scheduledAt, searchRoutes, searchStops } from '../src/data';
import { buildFixtureData, loadFixtureData } from './fixture';

let out: string;
let data: Data;
beforeAll(async () => {
  out = buildFixtureData();
  data = await loadFixtureData(out);
});

describe('GTFS build script', () => {
  it('groups trips into patterns with branch and direction labels', () => {
    const patterns = JSON.parse(readFileSync(join(out, 'patterns.json'), 'utf8'));
    const south = patterns.find((p: any) => p.r === '134' && p.d === 0);
    expect(south).toMatchObject({ b: '134D', dl: 'South', h: 'Scarborough Centre Stn via Centennial College', s: ['9901', 'C1', 'C2', '14766'] });
    expect(south.t).toEqual([0, 60, 140, 240]); // tenths of a minute
  });

  it('keeps timetables only for the commute routes', () => {
    const sched = JSON.parse(readFileSync(join(out, 'schedule.json'), 'utf8'));
    const routes = Object.keys(sched.trips).map((i) => data.patterns[Number(i)].r);
    expect(new Set(routes)).toEqual(new Set(['134', '85', '131']));
    expect(Object.values(sched.calendar).some((c: any) => c.remove.includes('20261225'))).toBe(true);
  });

  it('lists every served stop with the routes that use it', () => {
    expect(data.stopById.get('C2')?.routes).toEqual(['85', '131', '134']);
    expect(data.stopById.get('14766')?.name).toBe('Scarborough Centre Station');
  });
});

describe('lookups', () => {
  it('finds stops by name words, ignoring case and "stn"', () => {
    expect(searchStops(data, 'progress sheppard').map((s) => s.id)).toEqual(['C2']);
    expect(searchStops(data, 'scarborough centre stn').length).toBe(2);
  });

  it('finds stops by stop number and routes by number', () => {
    expect(searchStops(data, '9901').map((s) => s.id)).toEqual(['9901']);
    expect(searchRoutes(data, '13').map((r) => r.short)).toEqual(['131', '134']);
  });

  it('finds nearby stops sorted by distance', () => {
    const near = nearbyStops(data, { lat: 43.7368, lon: -79.3328 }, 300);
    expect(near.map((n) => n.stop.id)).toEqual(['9906', '9901']);
  });
});

describe('timetable', () => {
  it('returns scheduled departures for the right service day', () => {
    // A Wednesday at 08:00 local time
    const from = new Date(2026, 11, 9, 8, 0).getTime() / 1000;
    const deps = scheduledAt(data, '9901', from, from + 3599);
    expect(deps.length).toBe(4); // every 15 minutes
    expect(deps.every((d) => d.pattern.b === '134D' && d.source === 'scheduled')).toBe(true);
  });

  it('uses the holiday calendar (Christmas runs the Sunday service only)', () => {
    const from = new Date(2026, 11, 25, 8, 0).getTime() / 1000;
    const deps = scheduledAt(data, '9901', from, from + 3599);
    expect(deps.length).toBe(4); // Sunday service added, weekday removed — no doubles
  });
});
