// A tiny, made-up GTFS feed shaped like the TTC's, used by the tests.
// Two stops near a made-up "home", a "Scarborough Centre Station" and three routes.
// Coordinates are invented (not the real stops), but keep realistic distances:
//   134D  home -> STC (direct)      and STC -> home
//   85    Sheppard -> Progress & Sheppard (feeds the 131)
//   131   Progress & Sheppard -> Nugget -> STC
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import type { Data } from '../src/data';

const hm = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:00`;

export const STOPS: [string, string, number, number][] = [
  ['9901', 'Example Way at Maple Dr', 43.736871, -79.33276],
  ['9906', 'Example Way at Maple Dr South Side', 43.73675, -79.3328],
  ['C1', 'Progress Ave at Centennial College', 43.7237, -79.3337],
  ['C2', 'Progress Ave at Sheppard Ave East', 43.7287, -79.3447],
  ['14766', 'Scarborough Centre Station', 43.713199, -79.361946],
  ['14760', 'Scarborough Centre Station', 43.71287, -79.363265],
  ['S1', 'Sheppard Ave East at Markham Rd', 43.7387, -79.3147],
  ['S2', 'Sheppard Ave East at Brimley Rd', 43.7337, -79.3297],
  ['N1', 'Nugget Ave at Brimley Rd', 43.7187, -79.3547],
];

export function makeZip(): string {
  const st: string[] = [];
  const trips: string[] = [];
  let n = 0;
  const add = (route: string, svc: number, dir: number, head: string, stops: string[], offs: number[], start: number) => {
    const id = `T${n++}`;
    trips.push(`${route},${svc},${id},${head},,${dir},1,s${route}${dir},1,1`);
    stops.forEach((s, i) => st.push(`${id},${hm(start + offs[i] * 60)},${hm(start + offs[i] * 60)},${s},${i + 1},,0,0,`));
  };
  for (let t = 5 * 3600; t < 26 * 3600; t += 15 * 60) {
    for (const svc of [1, 2, 3]) {
      add('134', svc, 0, 'South - 134D Progress towards Scarborough Centre Stn via Centennial College', ['9901', 'C1', 'C2', '14766'], [0, 6, 14, 24], t);
      add('134', svc, 1, 'North - 134D Progress towards Finch via Centennial College', ['14760', 'C2', 'C1', '9906'], [0, 9, 17, 23], t + 300);
      add('85', svc, 1, 'West - 85 Sheppard East towards Don Mills Station', ['S1', 'S2', 'C2'], [0, 5, 9], t + 120);
      add('131', svc, 0, 'South - 131 Nugget towards Scarborough Centre Stn', ['C2', 'N1', '14766'], [0, 7, 12], t + 420);
    }
  }
  const files: Record<string, string> = {
    'routes.txt': 'route_id,agency_id,route_short_name,route_long_name,route_desc,route_type,route_url,route_color,route_text_color\r\n134,1,134,Progress,,3,,ED1C24,FFFFFF\r\n85,1,85,Sheppard East,,3,,ED1C24,FFFFFF\r\n131,1,131,Nugget,,3,,ED1C24,FFFFFF\r\n',
    'trips.txt': 'route_id,service_id,trip_id,trip_headsign,trip_short_name,direction_id,block_id,shape_id,wheelchair_accessible,bikes_allowed\r\n' + trips.join('\r\n') + '\r\n',
    'stops.txt': 'stop_id,stop_code,stop_name,stop_desc,stop_lat,stop_lon,zone_id,stop_url,location_type,parent_station,stop_timezone,wheelchair_boarding\r\n' + STOPS.map((s) => `${s[0]},${s[0]},"${s[1]}",,${s[2]},${s[3]},,,,,,1`).join('\r\n') + '\r\n',
    'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence,stop_headsign,pickup_type,drop_off_type,shape_dist_traveled\r\n' + st.join('\r\n') + '\r\n',
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\r\n1,1,1,1,1,1,0,0,20260101,20301231\r\n2,0,0,0,0,0,1,0,20260101,20301231\r\n3,0,0,0,0,0,0,1,20260101,20301231\r\n',
    'calendar_dates.txt': 'service_id,date,exception_type\r\n1,20261225,2\r\n3,20261225,1\r\n',
    'shapes.txt': 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence,shape_dist_traveled\r\ns1340,43.736871,-79.33276,1,\r\ns1340,43.7237,-79.3337,2,\r\ns1340,43.7287,-79.3447,3,\r\ns1340,43.713199,-79.361946,4,\r\n',
  };
  const dir = mkdtempSync(join(tmpdir(), 'tp-gtfs-'));
  const zip = join(dir, 'gtfs.zip');
  writeFileSync(zip, zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
  return zip;
}

/** Runs the real build script on the fixture feed and returns the output folder. */
export function buildFixtureData(): string {
  const out = mkdtempSync(join(tmpdir(), 'tp-data-'));
  execFileSync(process.execPath, ['scripts/build-gtfs.mjs'], { env: { ...process.env, GTFS_ZIP: makeZip(), GTFS_OUT: out }, stdio: 'pipe' });
  return out;
}

/** Loads the built JSON through the app's own loader by pointing fetch at the folder. */
export async function loadFixtureData(out: string): Promise<Data> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => new Response(new Uint8Array(readFileSync(join(out, String(url).replace("/data/", "")))))) as typeof fetch;
  try {
    const { loadData } = await import('../src/data');
    return await loadData();
  } finally {
    globalThis.fetch = realFetch;
  }
}
