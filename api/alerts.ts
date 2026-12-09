// GET /api/alerts?routes=134,85   (no routes = all alerts)
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getFeed, eventTime, json, list } from './_lib/rt.js';

const text = (t: any): string => t?.translation?.find((x: any) => !x.language || x.language.startsWith('en'))?.text || t?.translation?.[0]?.text || '';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const routes = new Set(list(req.query.routes));
  const { feed, status } = await getFeed('alerts');
  const now = Date.now() / 1000;
  const alerts: any[] = [];
  if (feed) {
    for (const e of feed.entity) {
      const a = e.alert;
      if (!a) continue;
      const periods = (a.activePeriod || []).map((p) => [eventTime({ time: p.start }), eventTime({ time: p.end })]);
      if (periods.length && !periods.some(([s, en]) => (!s || s <= now + 3600) && (!en || en >= now))) continue;
      const ents = a.informedEntity || [];
      const rs = [...new Set(ents.map((x) => x.routeId || x.trip?.routeId).filter(Boolean) as string[])];
      if (routes.size && !rs.some((r) => routes.has(r))) continue;
      alerts.push({
        id: e.id,
        header: text(a.headerText),
        description: text(a.descriptionText),
        effect: a.effect,
        routes: rs,
        stops: [...new Set(ents.map((x) => x.stopId).filter(Boolean))],
        periods,
      });
    }
  }
  json(res, { status, alerts }, 60);
}
