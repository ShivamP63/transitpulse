from datetime import datetime, timezone
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from .config import settings
from .gtfs import fetch_feed, parse_vehicles, parse_alerts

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
    # Stop-specific prediction joining needs the current static GTFS bundle. Until that bundle is configured,
    # return an explicit unavailable state rather than fabricated or schedule-only data.
    return {"stop_id":stop_id,"source":"TTC GTFS-Realtime trips","status":"unavailable","reason":"Static TTC GTFS stop/trip index is not configured yet; no arrival values are fabricated.","arrivals":[]}
