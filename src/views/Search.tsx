import { useMemo, useState } from 'react';
import { Data, nearbyStops, searchRoutes, searchStops, Stop } from '../data';
import { useSettings } from '../settings';
import { Empty, Icon, RouteBadge } from '../ui';

export function StopRow({ data, stop, onClick, extra }: { data: Data; stop: Stop; onClick: () => void; extra?: string }) {
  return (
    <button className="row" onClick={onClick}>
      <span className="row-icon"><Icon name="pin" /></span>
      <span className="row-main">
        <span className="row-title">{stop.name}</span>
        <span className="row-sub">#{stop.code || stop.id}{extra ? ` · ${extra}` : ''}</span>
      </span>
      <span className="row-badges">{stop.routes.slice(0, 4).map((r) => <RouteBadge key={r} data={data} route={r} size="sm" />)}{stop.routes.length > 4 && <small>+{stop.routes.length - 4}</small>}</span>
    </button>
  );
}

export function Search({ data, openStop, openRoute }: { data: Data; openStop: (id: string) => void; openRoute: (id: string) => void }) {
  const [q, setQ] = useState('');
  const s = useSettings();
  const [nearby, setNearby] = useState<{ stop: Stop; m: number }[] | null>(null);
  const [locErr, setLocErr] = useState('');
  const routes = useMemo(() => searchRoutes(data, q), [data, q]);
  const stops = useMemo(() => searchStops(data, q), [data, q]);

  const locate = () => {
    setLocErr('');
    navigator.geolocation?.getCurrentPosition(
      (pos) => setNearby(nearbyStops(data, { lat: pos.coords.latitude, lon: pos.coords.longitude }, 500, 15)),
      () => setLocErr('Location is off. Allow location for this site in Chrome to see stops near you.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div className="page">
      <header className="top"><div><div className="eyebrow">Any TTC stop or route</div><h1>Search</h1></div></header>
      <div className="searchbox">
        <Icon name="search" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Stop name, stop #, or route (e.g. 85)" enterKeyHint="search" />
        {q && <button className="clear" onClick={() => setQ('')}>×</button>}
      </div>

      {q ? (
        <>
          {routes.length > 0 && <h2 className="section">Routes</h2>}
          <div className="route-grid">
            {routes.map((r) => (
              <button key={r.id} className="route-tile" onClick={() => openRoute(r.id)}>
                <RouteBadge data={data} route={r.id} size="lg" /><span>{r.long}</span>
              </button>
            ))}
          </div>
          {stops.length > 0 && <h2 className="section">Stops</h2>}
          <div className="list">{stops.map((st) => <StopRow key={st.id} data={data} stop={st} onClick={() => openStop(st.id)} />)}</div>
          {!routes.length && !stops.length && <Empty title="Nothing matches" icon="🔎">Try part of a street name, like “Sheppard” or “Progress”.</Empty>}
        </>
      ) : (
        <>
          <button className="btn wide" onClick={locate}><Icon name="locate" />Stops near me</button>
          {locErr && <p className="fine">{locErr}</p>}
          {nearby && (
            <>
              <h2 className="section">Near you</h2>
              <div className="list">{nearby.map((n) => <StopRow key={n.stop.id} data={data} stop={n.stop} extra={`${Math.round(n.m)} m`} onClick={() => openStop(n.stop.id)} />)}</div>
            </>
          )}
          {s.favourites.length > 0 && <h2 className="section">Favourites</h2>}
          <div className="list">{s.favourites.map((id) => data.stopById.get(id)).filter(Boolean).map((st) => <StopRow key={st!.id} data={data} stop={st!} onClick={() => openStop(st!.id)} />)}</div>
          {s.recents.filter((r) => !s.favourites.includes(r)).length > 0 && <h2 className="section">Recent</h2>}
          <div className="list">{s.recents.filter((r) => !s.favourites.includes(r)).map((id) => data.stopById.get(id)).filter(Boolean).map((st) => <StopRow key={st!.id} data={data} stop={st!} onClick={() => openStop(st!.id)} />)}</div>
          <h2 className="section">Your commute routes</h2>
          <div className="route-grid">
            {s.commuteRoutes.map((r) => (
              <button key={r} className="route-tile" onClick={() => openRoute(r)}>
                <RouteBadge data={data} route={r} size="lg" /><span>{data.routeById.get(r)?.long}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
