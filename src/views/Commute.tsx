import { useCallback, useEffect, useMemo, useState } from 'react';
import { Data, Departure, nearbyStops } from '../data';
import { JourneyCard } from '../Journey';
import { Alert, ArrivalsResponse, departuresAt, fetchAlerts, fetchArrivals } from '../live';
import { Journey, plan } from '../planner';
import { getSettings, updateSettings, useSettings } from '../settings';
import { Empty, FeedPill, Icon, Mins, RouteBadge, Spinner, useNow } from '../ui';

export function Commute({ data, openStop, openSettings }: { data: Data; openStop: (id: string) => void; openSettings: () => void }) {
  const s = useSettings();
  const now = useNow(10000);
  const auto: 'toWork' | 'toHome' = new Date().getHours() < 14 ? 'toWork' : 'toHome';
  const dir = s.direction === 'auto' ? auto : s.direction;
  const [anyRoute, setAnyRoute] = useState(false);
  const [state, setState] = useState<{ journeys: Journey[]; live: ArrivalsResponse | null; error?: string; at: number } | null>(null);
  const [board, setBoard] = useState<{ stopId: string; deps: Departure[] }[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [busy, setBusy] = useState(false);

  const from = dir === 'toWork' ? s.home : s.work;
  const to = dir === 'toWork' ? s.work : s.home;

  const refresh = useCallback(async () => {
    if (!from || !to) return; // no home set yet: nothing to plan
    setBusy(true);
    try {
      const routes = anyRoute ? null : getSettings().commuteRoutes;
      const r = await plan(data, from, to, { routes, maxWalk: s.maxWalk });
      // Board of next buses at the nearest stops for the commute routes
      const near = nearbyStops(data, from, s.maxWalk, 40)
        .filter((n) => n.stop.routes.some((rt) => s.commuteRoutes.includes(rt)))
        .slice(0, 6);
      let live = r.live;
      try {
        const extra = await fetchArrivals(near.map((n) => n.stop.id));
        live = live
          ? { ...live, arrivals: [...live.arrivals, ...extra.arrivals.filter((a) => !live!.arrivals.some((b) => b.trip === a.trip && b.stop === a.stop))], trips: { ...live.trips, ...extra.trips } }
          : extra;
      } catch { /* keep what we have */ }
      const t = Date.now() / 1000;
      setBoard(near.map((n) => ({
        stopId: n.stop.id,
        deps: departuresAt(data, live, n.stop.id, t - 30, t + 2 * 3600).filter((d) => s.commuteRoutes.includes(d.pattern.r)),
      })).filter((b) => b.deps.length));
      setState({ journeys: r.journeys, live: r.live || live, error: r.liveError, at: Date.now() });
    } catch (e: any) {
      setState({ journeys: [], live: null, error: e.message, at: Date.now() });
    } finally {
      setBusy(false);
    }
  }, [data, from?.lat, from?.lon, to?.lat, to?.lon, s.maxWalk, anyRoute, s.commuteRoutes.join()]);

  useEffect(() => {
    refresh();
    const id = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 30000);
    const vis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  useEffect(() => { fetchAlerts(s.commuteRoutes).then((r) => setAlerts(r.alerts)).catch(() => {}); }, [s.commuteRoutes.join()]);

  const upcoming = useMemo(() => (state?.journeys || []).filter((j) => j.leaveAt > now - 120), [state, now]);
  const greeting = (() => { const h = new Date().getHours(); return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; })();

  return (
    <div className="page">
      <header className="top">
        <div>
          <div className="eyebrow">{greeting}</div>
          <h1>{dir === 'toWork' ? 'To work' : 'Home'}</h1>
        </div>
        <div className="top-actions">
          <button className="icon-btn" onClick={refresh} aria-label="Refresh"><span className={busy ? 'spin' : ''}><Icon name="refresh" /></span></button>
          <button className="icon-btn" onClick={openSettings} aria-label="Settings"><Icon name="gear" /></button>
        </div>
      </header>

      <div className="segmented" role="tablist">
        <button className={dir === 'toWork' ? 'on' : ''} onClick={() => updateSettings({ direction: 'toWork' })}>🏠 → Work</button>
        <button className={dir === 'toHome' ? 'on' : ''} onClick={() => updateSettings({ direction: 'toHome' })}>Work → 🏠</button>
      </div>

      <div className="status-row">
        <FeedPill status={state?.live?.status} updated={state?.at} />
        <label className="toggle"><input type="checkbox" checked={anyRoute} onChange={(e) => setAnyRoute(e.target.checked)} /> Any TTC route</label>
      </div>

      {!s.home && (
        <button className="hint" onClick={openSettings}>
          <span style={{ fontSize: 22 }}>🏠</span>
          <div><b>Set your home</b><span>Tap to add your address and see your commute. It's saved on this phone only.</span></div>
        </button>
      )}

      {alerts.length > 0 && (
        <div className="alerts">
          {alerts.slice(0, 3).map((a) => (
            <details key={a.id} className="alert">
              <summary><span className="alert-dot" />{a.routes.map((r) => <RouteBadge key={r} data={data} route={r} size="sm" />)} {a.header}</summary>
              {a.description && <p>{a.description}</p>}
            </details>
          ))}
        </div>
      )}

      {!s.home ? (
        <Empty title="Add your home to plan your commute" icon="🏠">
          Set your home (and work, if it isn't Scarborough Centre) in Settings. Meanwhile, the Map, Search and Plan tabs work anywhere on the TTC.
        </Empty>
      ) : !state ? <Spinner label="Finding your next bus…" /> : upcoming.length ? (
        <>
          <JourneyCard data={data} j={upcoming[0]} now={now} featured onStop={openStop} />
          {upcoming.length > 1 && <h2 className="section">Later options</h2>}
          <div className="stack">
            {upcoming.slice(1, 6).map((j, i) => <JourneyCard key={i} data={data} j={j} now={now} onStop={openStop} />)}
          </div>
        </>
      ) : (
        <Empty title="No trips found right now" icon="🌙">
          {state.error ? `Live data problem: ${state.error}. ` : ''}
          {anyRoute ? 'Nothing in the next 3 hours.' : 'None of your commute routes run soon. Try “Any TTC route”.'}
        </Empty>
      )}

      {s.home && board.length > 0 && (
        <>
          <h2 className="section">Next buses near {dir === 'toWork' ? 'home' : 'work'}</h2>
          <div className="board">
            {board.map((b) => <StopBoard key={b.stopId} data={data} stopId={b.stopId} deps={b.deps} now={now} onOpen={openStop} />)}
          </div>
        </>
      )}
      <p className="fine">Live times come from the TTC’s official real-time feed. “Timetable” means no live prediction yet, so the scheduled time is shown.</p>
    </div>
  );
}

export function StopBoard({ data, stopId, deps, now, onOpen }: { data: Data; stopId: string; deps: Departure[]; now: number; onOpen: (id: string) => void }) {
  const stop = data.stopById.get(stopId);
  const groups = new Map<string, Departure[]>();
  for (const d of deps) {
    const k = `${d.pattern.b}|${d.pattern.h}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(d);
  }
  return (
    <button className="stop-board" onClick={() => onOpen(stopId)}>
      <div className="stop-board-head"><Icon name="pin" /><span>{stop?.name}</span><small>#{stop?.code || stopId}</small></div>
      {[...groups.values()].slice(0, 5).map((g) => (
        <div className="dep-row" key={g[0].pattern.i}>
          <RouteBadge data={data} route={g[0].pattern.r} branch={g[0].pattern.b} />
          <span className="towards">{g[0].pattern.h}</span>
          <span className="times">{g.slice(0, 3).map((d, i) => <Mins key={i} time={d.time} now={now} source={d.source} />)}</span>
        </div>
      ))}
    </button>
  );
}
