"""Build the small priority-route index used by /arrivals from Toronto's official GTFS zip.
Run during deployment: python scripts/build_priority_index.py"""
import csv, io, json, os, urllib.request, zipfile
ROUTES={'134','134D','131','85','985'}
URL='https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7795b45e-e65a-4465-81fc-c36b9dfff169/resource/cfb6b2b8-6191-41e3-bda1-b175c51148cb/download/opendata_ttc_schedules.zip'
z=zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(URL, timeout=120).read()))
trips={}
with z.open('trips.txt') as f:
  for r in csv.DictReader(io.TextIOWrapper(f,'utf-8-sig')):
    if r['route_id'] in ROUTES: trips[r['trip_id']]={k:r.get(k) for k in ('route_id','direction_id','trip_headsign')}
stops={}
with z.open('stops.txt') as f:
  for r in csv.DictReader(io.TextIOWrapper(f,'utf-8-sig')): stops[r['stop_id']]={k:r.get(k) for k in ('stop_id','stop_name','stop_lat','stop_lon')}
by_stop={}
with z.open('stop_times.txt') as f:
  for r in csv.DictReader(io.TextIOWrapper(f,'utf-8-sig')):
    t=trips.get(r['trip_id'])
    if t: by_stop.setdefault(r['stop_id'],[]).append({'trip_id':r['trip_id'],**t,'stop_sequence':r['stop_sequence'],'arrival_time':r['arrival_time'],'departure_time':r['departure_time']})
out={'generated_from':URL,'routes':sorted(ROUTES),'stops':{sid:{**stops.get(sid,{'stop_id':sid}),'times':times} for sid,times in by_stop.items()}}
os.makedirs('backend/data',exist_ok=True)
with open('backend/data/priority.json','w') as f: json.dump(out,f,separators=(',',':'))
print(f"indexed {len(by_stop)} stops from {len(trips)} trips")
