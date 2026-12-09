import { useEffect, useMemo, useState } from 'react';
import { Data } from '../data';
import { fetchVehicles, Vehicle } from '../live';
import { Icon, RouteBadge } from '../ui';

export function RoutePage({ data, routeId, onBack, openStop, showOnMap }: {
  data: Data; routeId: string; onBack: () => void; openStop: (id: string) => void; showOnMap: (route: string) => void;
}) {
  const route = data.routeById.get(routeId);
  const patterns = useMemo(() => (data.patternsByRoute.get(routeId) || []).slice().sort((a, b) => a.d - b.d || b.n - a.n), [data, routeId]);
  const [sel, setSel] = useState(patterns[0]?.i ?? -1);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  useEffect(() => { fetchVehicles([routeId]).then((r) => setVehicles(r.vehicles)).catch(() => {}); }, [routeId]);
  const p = data.patterns[sel];

  return (
    <div className="page detail">
      <div className="detail-bar">
        <button className="back" onClick={onBack}><Icon name="back" /></button>
        <button className="icon-btn" onClick={() => showOnMap(routeId)} aria-label="Show on map"><Icon name="map" /></button>
      </div>
      <div className="route-title">
        <RouteBadge data={data} route={routeId} size="lg" />
        <div>
          <h1 className="detail-title">{route?.long || routeId}</h1>
          <div className="sub">{vehicles.length ? `${vehicles.length} bus${vehicles.length === 1 ? '' : 'es'} running now` : 'No live vehicles right now'}</div>
        </div>
      </div>
      <div className="variant-list">
        {patterns.map((x) => (
          <button key={x.i} className={`variant ${x.i === sel ? 'on' : ''}`} onClick={() => setSel(x.i)}>
            <RouteBadge data={data} route={x.r} branch={x.b} size="sm" />
            <span>{x.dl && `${x.dl} · `}{x.h}</span>
          </button>
        ))}
      </div>
      {p && (
        <ol className="line">
          {p.s.map((sid, k) => {
            const st = data.stopById.get(sid);
            const busHere = vehicles.some((v) => v.stop === sid);
            return (
              <li key={sid + k} className={k === 0 || k === p.s.length - 1 ? 'end' : ''}>
                <button className="line-stop" onClick={() => openStop(sid)}>
                  <span className="line-name">{st?.name || sid}{busHere && <span className="bus-here">🚌</span>}</span>
                  <span className="line-min">{k === 0 ? '' : `+${Math.round(p.t[k] / 10)}′`}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
