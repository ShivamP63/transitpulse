// GET /api/vehicles?routes=134,85              (no routes = every vehicle)
// GET /api/vehicles?bbox=minLat,minLon,maxLat,maxLon   (only vehicles inside the map view)
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getFeed, eventTime, json, list } from './_lib/rt.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const routes = new Set(list(req.query.routes));
  const bb = list(req.query.bbox).map(Number);
  const box = bb.length === 4 && bb.every(Number.isFinite) ? bb : null;
  const { feed, status } = await getFeed('vehicles');
  const vehicles: any[] = [];
  if (feed) {
    for (const e of feed.entity) {
      const v = e.vehicle;
      if (!v?.position) continue;
      const route = v.trip?.routeId || '';
      if (!route) continue; // not in service (e.g. parked at a garage)
      if (routes.size && !routes.has(route)) continue;
      const { latitude: la, longitude: lo } = v.position;
      if (box && (la < box[0] || lo < box[1] || la > box[2] || lo > box[3])) continue;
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
