// GET /api/vehicles?routes=134,85   (no routes = every vehicle)
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getFeed, eventTime, json, list } from './_lib/rt.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const routes = new Set(list(req.query.routes));
  const { feed, status } = await getFeed('vehicles');
  const vehicles: any[] = [];
  if (feed) {
    for (const e of feed.entity) {
      const v = e.vehicle;
      if (!v?.position) continue;
      const route = v.trip?.routeId || '';
      if (routes.size && !routes.has(route)) continue;
      vehicles.push({
        id: v.vehicle?.id || e.id,
        label: v.vehicle?.label || undefined,
        route,
        trip: v.trip?.tripId || undefined,
        lat: +Number(v.position.latitude).toFixed(5),
        lon: +Number(v.position.longitude).toFixed(5),
        bearing: v.position.bearing ?? undefined,
        time: eventTime({ time: v.timestamp }),
        stop: v.stopId || undefined,
      });
    }
  }
  json(res, { status, vehicles }, 10);
}
