from datetime import datetime, timezone
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .gtfs import fetch_feed, parse_vehicles, parse_alerts, parse_trip_updates
import json
from pathlib import Path

app=FastAPI(title="TransitPulse API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173","http://localhost:4173"], allow_credentials=False, allow_methods=["GET"], allow_headers=["*"])

@app.get("/health")
async def health(): return {"status":"ok","service":"transitpulse-api","timezone":"America/Toronto"}

@app.get("/feed-status")
async def feed_status():
    _, v=await fetch_feed(settings.vehicles_url,"vehicles")
    _, t=await fetch_feed(settings.trips_url,"trips")
    _, a=await fetch_feed(settings.alerts_url,"alerts")
    return {"feeds":[v,t,a],"checked_at":datetime.now(timezone.utc).isoformat()}

@app.get("/vehicles")
async def vehicles(route: str|None=Query(default=None)):
    feed,meta=await fetch_feed(settings.vehicles_url,"vehicles")
    rows=parse_vehicles(feed)
    if route: rows=[x for x in rows if x["route_id"]==route]
    return {"source":"TTC GTFS-Realtime vehicles","feed_status":meta,"vehicles":rows}

@app.get("/alerts")
async def alerts():
    feed,meta=await fetch_feed(settings.alerts_url,"alerts")
    return {"source":"TTC GTFS-Realtime alerts","feed_status":meta,"alerts":parse_alerts(feed)}

@app.get("/arrivals")
async def arrivals(stop_id: str):
    """Join genuine TTC trip updates with the checked-in priority-route schedule index."""
    index_path = Path(__file__).resolve().parents[1] / "data" / "priority.json"
    if not index_path.exists():
        return {"stop_id":stop_id,"source":"TTC GTFS-Realtime trips","status":"unavailable","reason":"Priority static GTFS index is not configured; no arrival values are fabricated.","arrivals":[]}
    index=json.loads(index_path.read_text())
    stop=index.get("stops",{}).get(stop_id)
    if not stop:
        return {"stop_id":stop_id,"source":"TTC GTFS-Realtime trips","status":"unavailable","reason":"Stop is not in the priority-route index.","arrivals":[]}
    feed,meta=await fetch_feed(settings.trips_url,"trips")
    updates=[u for u in parse_trip_updates(feed) if u["stop_id"]==stop_id]
    by_trip={u["trip_id"]:u for u in updates if u.get("trip_id")}
    rows=[]
    for scheduled in stop.get("times",[]):
        update=by_trip.get(scheduled["trip_id"])
        if not update: continue
        rows.append({"stop_id":stop_id,"route_id":scheduled["route_id"],"route_label":scheduled["route_id"],"direction_id":scheduled.get("direction_id"),"trip_id":scheduled["trip_id"],"scheduled_time":scheduled.get("arrival_time"),"predicted_time":update.get("predicted_time"),"status":"cancelled" if update.get("schedule_relationship")==3 else "predicted","stale":bool(meta.get("stale"))})
    return {"stop_id":stop_id,"stop_name":stop.get("stop_name"),"source":"TTC GTFS-Realtime trips joined to Toronto static GTFS","feed_status":meta,"status":"live" if rows and not meta.get("stale") else ("stale" if rows else "unavailable"),"arrivals":rows[:20]}
