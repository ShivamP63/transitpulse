// Trip planner: direct buses and one-transfer trips between two points, timed with live TTC
// predictions where available and the timetable otherwise.
import { Data, Pattern, Point, metres, nearbyStops, offsetMin, walkMin } from './data';
import { ArrivalsResponse, departuresAt, fetchArrivals, liveAlightTime } from './live';

export type Leg = {
  route: string; branch: string; towards: string; dirLabel: string;
  from: string; to: string; // stop ids
  dep: number; arr: number; // epoch seconds
  source: 'live' | 'scheduled'; arrLive: boolean; stops: number;
};
export type Journey = { leaveAt: number; arriveAt: number; walkStart: number; walkEnd: number; transferWalk: number; legs: Leg[] };
export type PlanResult = { journeys: Journey[]; live: ArrivalsResponse | null; liveError?: string; noStopsNear?: 'from' | 'to' };

type Cand = {
  a: { p: Pattern; k: number; q: number };
  b?: { p: Pattern; m: number; n: number };
  walkO: number; walkX: number; walkD: number; est: number;
};

const TRANSFER_RADIUS = 250;

export async function plan(
  data: Data, from: Point, to: Point,
  opts: { routes?: string[] | null; maxWalk: number; now?: number },
): Promise<PlanResult> {
  const now = opts.now ?? Date.now() / 1000;
  const allowed = (p: Pattern) => !opts.routes || opts.routes.includes(p.r);
  const oStops = nearbyStops(data, from, opts.maxWalk, 30);
  const dStops = nearbyStops(data, to, opts.maxWalk, 30);
  if (!oStops.length) return { journeys: [], live: null, noStopsNear: 'from' };
  if (!dStops.length) return { journeys: [], live: null, noStopsNear: 'to' };
  const dWalk = new Map(dStops.map((d) => [d.stop.id, walkMin(d.m)]));

  const cands = new Map<string, Cand>();
  const keep = (key: string, c: Cand) => { const old = cands.get(key); if (!old || c.est < old.est) cands.set(key, c); };

  // Stops reachable to the destination by one bus: stop -> best (pattern, board idx, alight idx)
  const reach = new Map<string, { p: Pattern; m: number; n: number; w: number; ride: number }[]>();
  for (const d of dStops) {
    for (const [pi, n] of data.patternsByStop.get(d.stop.id) || []) {
      const p = data.patterns[pi];
      if (!allowed(p) || n === 0) continue;
      const w = dWalk.get(d.stop.id)!;
      for (let m = 0; m < n; m++) {
        const y = p.s[m];
        let arr = reach.get(y);
        if (!arr) reach.set(y, (arr = []));
        const ride = (p.t[n] - p.t[m]) / 10;
        const ex = arr.find((e) => e.p.i === p.i);
        if (!ex) arr.push({ p, m, n, w, ride });
        else if (ride + w < ex.ride + ex.w) Object.assign(ex, { m, n, w, ride });
      }
    }
  }

  const nearCache = new Map<string, { id: string; w: number }[]>();
  const near = (sid: string) => {
    let r = nearCache.get(sid);
    if (!r) {
      const s = data.stopById.get(sid)!;
      r = nearbyStops(data, s, TRANSFER_RADIUS, 12).map((x) => ({ id: x.stop.id, w: walkMin(x.m) }));
      nearCache.set(sid, r);
    }
    return r;
  };

  for (const o of oStops) {
    const walkO = walkMin(o.m);
    for (const [pi, k] of data.patternsByStop.get(o.stop.id) || []) {
      const pA = data.patterns[pi];
      if (!allowed(pA) || k === pA.s.length - 1) continue;
      for (let q = k + 1; q < pA.s.length; q++) {
        const x = pA.s[q];
        const rideA = (pA.t[q] - pA.t[k]) / 10;
        // direct
        const wd = dWalk.get(x);
        if (wd !== undefined) keep(`D|${pA.r}|${pA.d}|${x}`, { a: { p: pA, k, q }, walkO, walkX: 0, walkD: wd, est: walkO + rideA + wd + 3 });
        // one transfer
        if (rideA < 2) continue;
        for (const y of near(x)) {
          for (const e of reach.get(y.id) || []) {
            if (e.p.r === pA.r) continue;
            const est = walkO + rideA + y.w + 7 + e.ride + e.w;
            keep(`T|${pA.r}|${pA.d}|${e.p.r}|${e.p.d}`, { a: { p: pA, k, q }, b: { p: e.p, m: e.m, n: e.n }, walkO, walkX: y.w, walkD: e.w, est });
          }
        }
      }
    }
  }

  let list = [...cands.values()].sort((a, b) => a.est - b.est);
  if (!list.length) return { journeys: [], live: null };
  const bestDirect = list.find((c) => !c.b)?.est ?? Infinity;
  // Drop transfer trips that can't plausibly beat a direct bus.
  list = list.filter((c) => !c.b || c.est < bestDirect + 5).slice(0, 14);

  const boardStops = new Set<string>();
  for (const c of list) { boardStops.add(c.a.p.s[c.a.k]); if (c.b) boardStops.add(c.b.p.s[c.b.m]); }
  let live: ArrivalsResponse | null = null;
  let liveError: string | undefined;
  try { live = await fetchArrivals([...boardStops]); } catch (e: any) { liveError = e.message; }

  const journeys: Journey[] = [];
  const horizon = now + 3 * 3600;
  for (const c of list) {
    const boardA = c.a.p.s[c.a.k], alightA = c.a.p.s[c.a.q];
    const depsA = departuresAt(data, live, boardA, now + c.walkO * 60, horizon)
      .filter((d) => d.pattern.r === c.a.p.r && d.pattern.s.indexOf(alightA, d.stopIndex + 1) > 0)
      .slice(0, 3);
    for (const dA of depsA) {
      const qi = dA.pattern.s.indexOf(alightA, dA.stopIndex + 1);
      const liveArr = dA.source === 'live' ? liveAlightTime(live, dA.trip, alightA) : null;
      const arrA = liveArr ?? dA.time + offsetMin(dA.pattern, dA.stopIndex, qi, dA.time) * 60;
      const legA: Leg = {
        route: dA.pattern.r, branch: dA.pattern.b, towards: dA.pattern.h, dirLabel: dA.pattern.dl,
        from: boardA, to: alightA, dep: dA.time, arr: arrA, source: dA.source, arrLive: !!liveArr, stops: qi - dA.stopIndex,
      };
      if (!c.b) {
        journeys.push({ leaveAt: dA.time - c.walkO * 60, arriveAt: arrA + c.walkD * 60, walkStart: c.walkO, walkEnd: c.walkD, transferWalk: 0, legs: [legA] });
        continue;
      }
      const boardB = c.b.p.s[c.b.m], alightB = c.b.p.s[c.b.n];
      const ready = arrA + c.walkX * 60 + 60;
      const dB = departuresAt(data, live, boardB, ready, ready + 5400)
        .find((d) => d.pattern.r === c.b!.p.r && d.pattern.s.indexOf(alightB, d.stopIndex + 1) > 0);
      if (!dB) continue;
      const ni = dB.pattern.s.indexOf(alightB, dB.stopIndex + 1);
      const liveArrB = dB.source === 'live' ? liveAlightTime(live, dB.trip, alightB) : null;
      const arrB = liveArrB ?? dB.time + offsetMin(dB.pattern, dB.stopIndex, ni, dB.time) * 60;
      journeys.push({
        leaveAt: dA.time - c.walkO * 60, arriveAt: arrB + c.walkD * 60, walkStart: c.walkO, walkEnd: c.walkD, transferWalk: c.walkX,
        legs: [legA, {
          route: dB.pattern.r, branch: dB.pattern.b, towards: dB.pattern.h, dirLabel: dB.pattern.dl,
          from: boardB, to: alightB, dep: dB.time, arr: arrB, source: dB.source, arrLive: !!liveArrB, stops: ni - dB.stopIndex,
        }],
      });
    }
  }

  // Remove duplicates (same buses) and options that are strictly worse than another.
  const seen = new Set<string>();
  const uniq = journeys
    .sort((a, b) => a.arriveAt - b.arriveAt || b.leaveAt - a.leaveAt)
    .filter((j) => {
      const key = j.legs.map((l) => `${l.route}@${Math.round(l.dep / 60)}`).join('>');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .filter((j, _, all) => !all.some((o) => o !== j && o.leaveAt >= j.leaveAt && o.arriveAt < j.arriveAt - 60));
  return { journeys: uniq.slice(0, 8), live, liveError };
}

export const fmtTime = (sec: number) => new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const minsFromNow = (sec: number, now = Date.now() / 1000) => Math.round((sec - now) / 60);
export { metres };
