from datetime import datetime, timezone
from typing import Any
import httpx
from google.transit import gtfs_realtime_pb2
from .config import settings

ROUTE_PRIORITY = {"134", "134D", "131", "85", "985"}

async def fetch_feed(url: str, feed_name: str) -> tuple[Any | None, dict]:
    now = datetime.now(timezone.utc)
    meta = {"feed": feed_name, "url": url, "fetched_at": now.isoformat(), "entity_count": 0, "stale": False}
    try:
        async with httpx.AsyncClient(timeout=settings.feed_timeout_seconds, follow_redirects=True) as client:
            response = await client.get(url, headers={"User-Agent": "TransitPulse/0.1"})
            response.raise_for_status()
        feed = gtfs_realtime_pb2.FeedMessage()
        feed.ParseFromString(response.content)
        meta["http_status"] = response.status_code
        meta["entity_count"] = len(feed.entity)
        if feed.header.timestamp:
            source = datetime.fromtimestamp(feed.header.timestamp, timezone.utc)
            meta["source_timestamp"] = source.isoformat()
            meta["stale"] = (now - source).total_seconds() > settings.stale_after_seconds
        return feed, meta
    except Exception as exc:
        meta["error"] = f"{type(exc).__name__}: {exc}"
        return None, meta

def _route_label(route_id: str | None) -> str | None:
    if not route_id: return None
    return route_id

def parse_vehicles(feed) -> list[dict]:
    if not feed: return []
    out=[]
    for entity in feed.entity:
        if not entity.HasField("vehicle") or not entity.vehicle.HasField("position"): continue
        v=entity.vehicle; trip=v.trip; pos=v.position
        route_id=trip.route_id or None
        # Keep priority routes first, but return all actual feed vehicles.
        out.append({"id": entity.id or v.vehicle.id, "route_id": route_id, "route_label": _route_label(route_id), "direction_id": trip.direction_id or None, "direction_label": None, "latitude": pos.latitude, "longitude": pos.longitude, "timestamp": datetime.fromtimestamp(v.timestamp, timezone.utc).isoformat() if v.timestamp else None, "stale": False})
    return out

def parse_alerts(feed) -> list[dict]:
    if not feed: return []
    out=[]
    for entity in feed.entity:
        if not entity.HasField("alert"): continue
        a=entity.alert
        def text(translations): return next((x.text for x in translations if x.text), None)
        periods=a.active_period
        p=periods[0] if periods else None
        out.append({"id":entity.id,"header":text(a.header_text.translation) or "TTC service alert","description":text(a.description_text.translation),"active_period_start":datetime.fromtimestamp(p.start,timezone.utc).isoformat() if p and p.start else None,"active_period_end":datetime.fromtimestamp(p.end,timezone.utc).isoformat() if p and p.end else None,"route_ids":[x.route_id for x in a.informed_entity if x.route_id]})
    return out

def parse_trip_updates(feed) -> list[dict]:
    """Return only actual TTC trip-stop predictions from a GTFS-RT feed."""
    if not feed: return []
    out=[]
    for entity in feed.entity:
        if not entity.HasField("trip_update"): continue
        update=entity.trip_update
        trip=update.trip
        for stop in update.stop_time_update:
            # TTC can publish an arrival or departure prediction. Prefer arrival.
            event = stop.arrival if stop.HasField("arrival") else (stop.departure if stop.HasField("departure") else None)
            if event is None or not event.time: continue
            out.append({
                "trip_id": trip.trip_id or None,
                "route_id": trip.route_id or None,
                "direction_id": str(trip.direction_id) if trip.HasField("direction_id") else None,
                "stop_id": stop.stop_id or None,
                "predicted_time": datetime.fromtimestamp(event.time, timezone.utc).isoformat(),
                "schedule_relationship": stop.schedule_relationship,
            })
    return out
