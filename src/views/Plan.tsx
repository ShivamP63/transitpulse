import { useEffect, useMemo, useState } from 'react';
import { Data, searchStops } from '../data';
import { JourneyCard } from '../Journey';
import { plan, PlanResult } from '../planner';
import { Place, getSettings, useSettings } from '../settings';
import { Empty, FeedPill, Icon, Spinner, useNow } from '../ui';

export type PlanEnd = Place & { kind: 'home' | 'work' | 'here' | 'stop'; stopId?: string };

export function stopPlace(data: Data, id: string): PlanEnd | null {
  const s = data.stopById.get(id);
  return s ? { kind: 'stop', stopId: id, lat: s.lat, lon: s.lon, label: s.name } : null;
}

function Picker({ data, title, onPick, onClose }: { data: Data; title: string; onPick: (p: PlanEnd) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const s = getSettings();
  const results = useMemo(() => searchStops(data, q, 25), [data, q]);
  const [locating, setLocating] = useState(false);
  const here = () => {
    setLocating(true);
    navigator.geolocation?.getCurrentPosition(
      (pos) => { setLocating(false); onPick({ kind: 'here', lat: pos.coords.latitude, lon: pos.coords.longitude, label: 'My location' }); },
      () => { setLocating(false); alert('Location is off. Allow location for this site in Chrome settings.'); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>{title}</strong><button className="icon-btn" onClick={onClose}>×</button></div>
        <div className="searchbox"><Icon name="search" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a stop" /></div>
        {!q && (
          <div className="list">
            <button className="row" onClick={here}><span className="row-icon"><Icon name="locate" /></span><span className="row-main"><span className="row-title">{locating ? 'Finding you…' : 'My location'}</span></span></button>
            {s.home && <button className="row" onClick={() => onPick({ ...s.home!, kind: 'home' })}><span className="row-icon">🏠</span><span className="row-main"><span className="row-title">{s.home.label}</span></span></button>}
            <button className="row" onClick={() => onPick({ ...s.work, kind: 'work' })}><span className="row-icon">🏢</span><span className="row-main"><span className="row-title">{s.work.label}</span></span></button>
            {s.favourites.map((id) => stopPlace(data, id)).filter(Boolean).map((p) => (
              <button key={p!.stopId} className="row" onClick={() => onPick(p!)}><span className="row-icon"><Icon name="star" /></span><span className="row-main"><span className="row-title">{p!.label}</span><span className="row-sub">#{p!.stopId}</span></span></button>
            ))}
          </div>
        )}
        <div className="list">
          {results.map((st) => (
            <button key={st.id} className="row" onClick={() => onPick(stopPlace(data, st.id)!)}>
              <span className="row-icon"><Icon name="pin" /></span>
              <span className="row-main"><span className="row-title">{st.name}</span><span className="row-sub">#{st.code || st.id} · {st.routes.slice(0, 6).join(', ')}</span></span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Plan({ data, from, to, setFrom, setTo, openStop }: {
  data: Data; from: PlanEnd | null; to: PlanEnd | null; setFrom: (p: PlanEnd | null) => void; setTo: (p: PlanEnd | null) => void; openStop: (id: string) => void;
}) {
  const s = useSettings();
  const now = useNow(10000);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [walk, setWalk] = useState(s.maxWalk);
  const [res, setRes] = useState<PlanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);

  useEffect(() => {
    if (!from || !to) { setRes(null); return; }
    let cancel = false;
    const run = async () => {
      setBusy(true);
      try {
        const r = await plan(data, from, to, { routes: onlyMine ? s.commuteRoutes : null, maxWalk: walk });
        if (!cancel) { setRes(r); setAt(Date.now()); }
      } finally { if (!cancel) setBusy(false); }
    };
    run();
    const id = setInterval(run, 45000);
    return () => { cancel = true; clearInterval(id); };
  }, [from?.lat, from?.lon, to?.lat, to?.lon, onlyMine, walk]);

  const field = (which: 'from' | 'to', p: PlanEnd | null) => (
    <button className="field" onClick={() => setPicking(which)}>
      <span className={`dot ${which}`} />
      <span className={p ? '' : 'placeholder'}>{p ? p.label : which === 'from' ? 'Choose start' : 'Choose destination'}</span>
    </button>
  );

  return (
    <div className="page">
      <header className="top"><div><div className="eyebrow">Anywhere on the TTC</div><h1>Plan a trip</h1></div></header>
      <div className="planner-box">
        <div className="fields">{field('from', from)}{field('to', to)}</div>
        <button className="icon-btn swap" onClick={() => { setFrom(to); setTo(from); }} aria-label="Swap"><Icon name="swap" /></button>
      </div>
      <div className="status-row">
        <label className="select">Walk up to
          <select value={walk} onChange={(e) => setWalk(Number(e.target.value))}>
            {[300, 450, 600, 800, 1000, 1300].map((m) => <option key={m} value={m}>{m} m (~{Math.round((m * 1.3) / 75)} min)</option>)}
          </select>
        </label>
        <label className="toggle"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> My routes only</label>
      </div>
      {from && to && <div className="status-row"><FeedPill status={res?.live?.status} updated={at} /></div>}

      {!from || !to ? (
        <Empty title="Where to?" icon="🗺️">Pick a start and a destination. Direct buses and trips with one transfer are shown, using live TTC predictions.</Empty>
      ) : busy && !res ? <Spinner label="Planning…" /> : res?.noStopsNear ? (
        <Empty title={`No stops within ${walk} m of the ${res.noStopsNear === 'from' ? 'start' : 'destination'}`} icon="🚶">Try a longer walking distance.</Empty>
      ) : res && res.journeys.filter((j) => j.leaveAt > now - 120).length ? (
        <div className="stack">
          {res.journeys.filter((j) => j.leaveAt > now - 120).map((j, i) => <JourneyCard key={i} data={data} j={j} now={now} featured={i === 0} onStop={openStop} />)}
        </div>
      ) : (
        <Empty title="No trips found" icon="🤔">
          {res?.liveError ? `Live data problem: ${res.liveError}. ` : ''}No direct or one-transfer trips in the next 3 hours{onlyMine ? ' on your routes' : ''}. Try a longer walk{onlyMine ? ' or all routes' : ''}.
        </Empty>
      )}
      {picking && (
        <Picker data={data} title={picking === 'from' ? 'Start' : 'Destination'} onClose={() => setPicking(null)}
          onPick={(p) => { (picking === 'from' ? setFrom : setTo)(p); setPicking(null); }} />
      )}
    </div>
  );
}
