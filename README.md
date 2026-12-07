# TransitPulse

Android-first TTC commute assistant using official TTC GTFS-Realtime feeds. The MVP deliberately labels live, stale, scheduled-only, and unavailable data separately.

## Local development

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

In a second shell:

```bash
cd frontend
npm install
npm run dev
```

The backend reads only the official BusTime feeds configured in `TTC_*_URL` environment variables. No sample vehicles are generated.

TransitPulse is an independent personal project, not an official TTC platform. It contains information licensed under the Open Government Licence – Toronto. It does not imply City of Toronto or TTC endorsement.

## Data and cost notes

Toronto Open Data and TTC feeds are used under the Open Government Licence – Toronto. The data itself is free to use, but hosting, map tiles, and push delivery must each be verified before claiming zero ongoing cost. The backend keeps source and freshness metadata so a future static-GTFS/arrival adapter can be added without presenting estimates as live predictions.
