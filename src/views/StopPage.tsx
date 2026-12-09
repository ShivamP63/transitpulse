import { useCallback, useEffect, useState } from 'react';
import { Data, Departure } from '../data';
import { ArrivalsResponse, departuresAt, fetchArrivals } from '../live';
import { addRecent, toggleFavourite, useSettings } from '../settings';
import { Empty, FeedPill, Icon, Mins, RouteBadge, Spinner, fmt, useNow } from '../ui';

export function StopPage({ data, stopId, onBack, openRoute, planFrom, planTo, showOnMap }: {
  data: Data; stopId: string; onBack: () => void; openRoute: (r: string) => void;
  planFrom: (id: string) => void; planTo: (id: string) => void; showOnMap: (id: string) => void;
}) {
  const stop = data.stopById.get(stopId);
  const s = useSettings();
  const now = useNow(10000);
  const [live, setLive] = useState<ArrivalsResponse | null>(null);
  const [at, setAt] = useState(0);
  const [err, setErr] = useState('');
  const [deps, setDeps] = useState<Departure[] | null>(null);

  const load = useCallback(async () => {
    let l: ArrivalsResponse | null = null;
    try { l = await fetchArrivals([stopId], 10000); setErr(''); } catch (e: any) { setErr(e.message); }
    const t = Date.now() / 1000;
    setLive(l);
    setAt(Date.now());
    setDeps(departuresAt(data, l, stopId, t - 30, t + 3 * 3600));
  }, [data, stopId]);

  useEffect(() => { addRecent(stopId); load(); const id = setInterval(load, 20000); return () => clearInterval(id); }, [load, stopId]);

  if (!stop) return <div className="page"><button className="back" onClick={onBack}><Icon name="back" />Back</button><Empty title="Stop not found" /></div>;
  const fav = s.favourites.includes(stopId);

  // Group by branch + destination for the top summary
  const groups = new Map<string, Departure[]>();
  for (const d of deps || []) {
    const k = `${d.pattern.b}|${d.pattern.h}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(d);
  }
  const unknownLive = (live?.arrivals || []).filter((a) => a.stop === stopId && !(deps || []).some((d) => d.trip === a.trip));

  return (
    <div className="page detail">
      <div className="detail-bar">
        <button className="back" onClick={onBack}><Icon name="back" /></button>
        <button className={`icon-btn ${fav ? 'gold' : ''}`} onClick={() => toggleFavourite(stopId)} aria-label="Favourite"><Icon name={fav ? 'star' : 'star-o'} /></button>
      </div>
      <h1 className="detail-title">{stop.name}</h1>
      <div className="meta-row">
        <span className="code">Stop #{stop.code || stop.id}</span>
        <FeedPill status={live?.status || (err ? { feed: 'trips', fetchedAt: '', feedTime: null, stale: false, error: err } : null)} updated={at} />
      </div>
      <div className="chips">
        {stop.routes.map((r) => <button key={r} className="chip" onClick={() => openRoute(r)}><RouteBadge data={data} route={r} size="sm" /></button>)}
      </div>
      <div className="actions">
        <button className="btn" onClick={() => planFrom(stopId)}>Plan from here</button>
        <button className="btn" onClick={() => planTo(stopId)}>Plan to here</button>
        <button className="btn ghost" onClick={() => showOnMap(stopId)}><Icon name="map" /></button>
      </div>

      {!deps ? <Spinner /> : groups.size ? (
        <div className="dep-groups">
          {[...groups.values()].map((g) => (
            <div className="dep-group" key={g[0].pattern.i}>
              <div className="dep-group-head" onClick={() => openRoute(g[0].pattern.r)}>
                <RouteBadge data={data} route={g[0].pattern.r} branch={g[0].pattern.b} size="lg" />
                <div>
                  <div className="towards strong">{g[0].pattern.h}</div>
                  <div className="sub">{g[0].pattern.dl}{g[0].pattern.dl ? 'bound' : ''}</div>
                </div>
              </div>
              <div className="dep-times">
                {g.slice(0, 4).map((d, i) => (
                  <div key={i} className="dep-time">
                    <Mins time={d.time} now={now} source={d.source} />
                    <small>{fmt(d.time)}</small>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : unknownLive.length ? null : (
        <Empty title="No buses predicted in the next 3 hours" icon="🕒">
          {stop.routes.some((r) => data.schedule.priority.includes(r)) ? 'Service may have ended for tonight.' : 'Live predictions appear once a bus is on its way.'}
        </Empty>
      )}
      {unknownLive.length > 0 && (
        <>
          <h2 className="section">Arriving here (buses ending or not yet matched)</h2>
          <div className="dep-group">
            {unknownLive.slice(0, 8).map((a, i) => (
              <div className="dep-row" key={i}>
                <RouteBadge data={data} route={a.route} size="sm" />
                <span className="towards">{fmt(a.time)}</span>
                <span className="times"><Mins time={a.time} now={now} source="live" /></span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
