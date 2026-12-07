from datetime import datetime, timezone
from pathlib import Path
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx, json
from google.transit import gtfs_realtime_pb2
app=FastAPI(title='TransitPulse API',version='0.3.0')
app.add_middleware(CORSMiddleware,allow_origins=['*'],allow_methods=['GET'],allow_headers=['*'])
URLS={'vehicles':'https://bustime.ttc.ca/gtfsrt/vehicles','trips':'https://bustime.ttc.ca/gtfsrt/trips','alerts':'https://bustime.ttc.ca/gtfsrt/alerts'}
def fetch(name):
 now=datetime.now(timezone.utc); meta={'feed':name,'url':URLS[name],'fetched_at':now.isoformat(),'entity_count':0,'stale':False}
 try:
  r=httpx.get(URLS[name],timeout=18,follow_redirects=True,headers={'User-Agent':'TransitPulse/0.3'}); r.raise_for_status(); f=gtfs_realtime_pb2.FeedMessage(); f.ParseFromString(r.content); meta['http_status']=r.status_code; meta['entity_count']=len(f.entity)
  if f.header.HasField('timestamp'):
   ts=datetime.fromtimestamp(f.header.timestamp,tz=timezone.utc); meta['source_timestamp']=ts.isoformat(); meta['stale']=(now-ts).total_seconds()>180
  return f,meta
 except Exception as e: meta['error']=type(e).__name__; return None,meta
def path_app(path): return path.startswith('/api/')
@app.get('/health')
@app.get('/api/health')
def health(): return {'status':'ok','service':'transitpulse-api','timezone':'America/Toronto'}
@app.get('/vehicles')
@app.get('/api/vehicles')
def vehicles(route: str|None=Query(default=None)):
 f,m=fetch('vehicles'); rows=[]
 if f:
  for e in f.entity:
   if not e.HasField('vehicle') or not e.vehicle.HasField('position'): continue
   v=e.vehicle; p=v.position; rid=v.trip.route_id if v.trip.HasField('route_id') else None
   if route and rid!=route: continue
   rows.append({'id':e.id or (v.vehicle.id if v.vehicle.HasField('id') else 'unknown'),'route_id':rid,'route_label':rid,'latitude':p.latitude,'longitude':p.longitude,'bearing':p.bearing if p.HasField('bearing') else None,'timestamp':datetime.fromtimestamp(v.timestamp,tz=timezone.utc).isoformat() if v.HasField('timestamp') else None,'stale':m['stale']})
 return {'source':'TTC GTFS-Realtime vehicles','feed_status':m,'vehicles':rows}
@app.get('/feed-status')
@app.get('/api/feed-status')
def feed_status(): return {'feeds':[fetch(n)[1] for n in URLS],'checked_at':datetime.now(timezone.utc).isoformat()}
@app.get('/alerts')
@app.get('/api/alerts')
def alerts():
 f,m=fetch('alerts'); out=[]
 if f:
  for e in f.entity:
   if e.HasField('alert'): out.append({'id':e.id,'active_periods':[{'start':p.start,'end':p.end} for p in e.alert.active_period],'informed_entity':[{'route_id':x.route_id,'stop_id':x.stop_id} for x in e.alert.informed_entity],'header_text':next(iter(e.alert.header_text.translation),{}).text if e.alert.HasField('header_text') else ''})
 return {'source':'TTC GTFS-Realtime alerts','feed_status':m,'alerts':out}
@app.get('/arrivals')
@app.get('/api/arrivals')
def arrivals(stop_id:str):
 idx=json.loads((Path(__file__).resolve().parents[1]/'priority.json').read_text()); stop=idx['stops'].get(stop_id)
 if not stop:return {'stop_id':stop_id,'source':'TTC GTFS-Realtime trips','status':'unavailable','reason':'Stop is not in the verified priority index.','arrivals':[]}
 f,m=fetch('trips'); updates={}
 if f:
  for e in f.entity:
   if not e.HasField('trip_update'):continue
   tu=e.trip_update; tid=tu.trip.trip_id; 
   for st in tu.stop_time_update:
    if st.stop_id==stop_id:
     pred=None
     if st.HasField('arrival') and st.arrival.HasField('time'): pred=datetime.fromtimestamp(st.arrival.time,tz=timezone.utc).isoformat()
     updates[tid]={'predicted_time':pred,'schedule_relationship':int(st.schedule_relationship)}
 rows=[]
 for s in stop.get('times',[]):
  trip_id, route_id, direction_id, arrival_time = s
  u=updates.get(trip_id);
  if not u:continue
  rows.append({'stop_id':stop_id,'route_id':route_id,'route_label':route_id,'direction_id':direction_id,'trip_id':trip_id,'scheduled_time':arrival_time,'predicted_time':u['predicted_time'],'status':'cancelled' if u['schedule_relationship']==3 else 'predicted','stale':m['stale']})
 return {'stop_id':stop_id,'stop_name':stop.get('stop_name'),'source':'TTC GTFS-Realtime trips joined to Toronto static GTFS','feed_status':m,'status':'live' if rows and not m['stale'] else ('stale' if rows else 'unavailable'),'arrivals':rows[:20]}
