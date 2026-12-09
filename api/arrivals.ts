// GET /api/arrivals?stops=4701,4706
// Live TTC predictions for the given stops, straight from the TTC trip-updates feed.
// For every trip that serves one of those stops, the trip's remaining predicted stops are
// returned too, so the app can work out transfers and which branch (e.g. 134 vs 134D) it is.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getFeed, eventTime, json, list } from './_lib/rt.js';

const HORIZON_S = 3 * 3600;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const stops = new Set(list(req.query.stops));
  const { feed, status } = await getFeed('trips');
  const now = Date.now() / 1000;
  const arrivals: { stop: string; route: string; trip: string; time: number; vehicle?: string }[] = [];
  const trips: Record<string, { route: string; stops: [string, number][] }> = {};

  if (feed && stops.size) {
    for (const e of feed.entity) {
      const tu = e.tripUpdate;
      if (!tu || tu.trip?.scheduleRelationship === 3 /* CANCELED */) continue;
      const route = tu.trip?.routeId || '';
      const trip = tu.trip?.tripId || e.id;
      const times: [string, number][] = [];
      let hit = false;
      for (const st of tu.stopTimeUpdate || []) {
        if (st.scheduleRelationship === 1 /* SKIPPED */ || st.scheduleRelationship === 2 /* NO_DATA */) continue;
        const t = eventTime(st.arrival) ?? eventTime(st.departure);
        const sid = st.stopId || '';
        if (!t || !sid) continue;
        times.push([sid, t]);
        if (stops.has(sid) && t > now - 60 && t < now + HORIZON_S) {
          hit = true;
          arrivals.push({ stop: sid, route, trip, time: t, vehicle: tu.vehicle?.id || undefined });
        }
      }
      if (hit) trips[trip] = { route, stops: times };
    }
  }
  arrivals.sort((a, b) => a.time - b.time);
  json(res, { status, now: Math.round(now), arrivals, trips });
}
