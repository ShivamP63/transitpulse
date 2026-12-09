import { useState } from 'react';
import { Data } from '../data';
import { DEFAULTS, GeoResult, searchAddress, updateSettings, useSettings } from '../settings';
import { RouteBadge } from '../ui';

export function SettingsSheet({ data, onClose }: { data: Data; onClose: () => void }) {
  const s = useSettings();
  const [routeInput, setRouteInput] = useState('');
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState<'home' | 'work' | null>(null);
  const [addr, setAddr] = useState('');
  const [found, setFound] = useState<GeoResult[] | null>(null);
  const [searching, setSearching] = useState(false);

  const find = async () => {
    if (!addr.trim()) return;
    setSearching(true); setFound(null);
    try { setFound(await searchAddress(addr)); } catch (e: any) { setMsg(e.message); } finally { setSearching(false); }
  };
  const choose = (r: GeoResult) => {
    const which = editing!;
    updateSettings({ [which]: { lat: r.lat, lon: r.lon, label: `${which === 'home' ? 'Home' : 'Work'} · ${r.label}` } });
    setMsg(`${which === 'home' ? 'Home' : 'Work'} set to ${r.label}. Saved on this device only.`);
    setEditing(null); setAddr(''); setFound(null);
  };

  const setPlace = (which: 'home' | 'work') => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => { updateSettings({ [which]: { lat: pos.coords.latitude, lon: pos.coords.longitude, label: which === 'home' ? 'Home' : 'Work' } }); setMsg(`${which === 'home' ? 'Home' : 'Work'} set to your current location.`); },
      () => setMsg('Location is off. Allow location for this site in Chrome settings.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  const addRoute = () => {
    const r = data.routes.find((x) => x.short.toLowerCase() === routeInput.trim().toLowerCase());
    if (!r) { setMsg(`No TTC route "${routeInput}"`); return; }
    if (!s.commuteRoutes.includes(r.id)) updateSettings({ commuteRoutes: [...s.commuteRoutes, r.id] });
    setRouteInput('');
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><strong>Settings</strong><button className="icon-btn" onClick={onClose}>×</button></div>

        <h3>Commute routes</h3>
        <p className="fine">The commute screen only uses these routes, alone or with one transfer between them.</p>
        <div className="chips">
          {s.commuteRoutes.map((r) => (
            <button key={r} className="chip removable" onClick={() => updateSettings({ commuteRoutes: s.commuteRoutes.filter((x) => x !== r) })}>
              <RouteBadge data={data} route={r} size="sm" /> ×
            </button>
          ))}
        </div>
        <div className="inline-form">
          <input value={routeInput} onChange={(e) => setRouteInput(e.target.value)} placeholder="Add route, e.g. 133" inputMode="numeric" />
          <button className="btn" onClick={addRoute}>Add</button>
        </div>

        <h3>Walking distance</h3>
        <div className="slider">
          <input type="range" min={250} max={1300} step={50} value={s.maxWalk} onChange={(e) => updateSettings({ maxWalk: Number(e.target.value) })} />
          <span>{s.maxWalk} m · ~{Math.round((s.maxWalk * 1.3) / 75)} min</span>
        </div>

        <h3>Places</h3>
        <p className="fine">Saved only on this device. Search an address, or stand there and tap “Here”.</p>
        {(['home', 'work'] as const).map((w) => (
          <div key={w}>
            <div className="place-row">
              <span>{w === 'home' ? '🏠' : '🏢'} {s[w]?.label ?? 'Home · not set'}</span>
              <span className="place-actions">
                <button className="btn small" onClick={() => { setEditing(editing === w ? null : w); setFound(null); setAddr(''); }}>Address</button>
                <button className="btn small" onClick={() => setPlace(w)}>Here</button>
              </span>
            </div>
            {editing === w && (
              <div className="addr">
                <div className="inline-form">
                  <input autoFocus value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} placeholder={w === 'home' ? 'e.g. 123 Main St' : 'e.g. 100 Queen St W'} />
                  <button className="btn" onClick={find}>{searching ? '…' : 'Find'}</button>
                </div>
                {found && (found.length ? (
                  <div className="list">
                    {found.map((r, i) => (
                      <button key={i} className="row" onClick={() => choose(r)}>
                        <span className="row-icon">📍</span>
                        <span className="row-main"><span className="row-title">{r.label}</span><span className="row-sub">{r.detail}</span></span>
                      </button>
                    ))}
                  </div>
                ) : <p className="fine">No matching address in Toronto.</p>)}
              </div>
            )}
          </div>
        ))}
        <button className="btn ghost small" onClick={() => { updateSettings({ home: DEFAULTS.home, work: DEFAULTS.work, maxWalk: DEFAULTS.maxWalk, commuteRoutes: DEFAULTS.commuteRoutes }); setMsg('Reset to defaults.'); }}>Reset places and routes</button>
        {msg && <p className="fine">{msg}</p>}

        <h3>Install on your phone</h3>
        <p className="fine">In Chrome, open the ⋮ menu and tap <b>Add to Home screen → Install</b>. TransitPulse then opens full-screen with its own icon.</p>

        <p className="fine legal">
          Timetable data built {new Date(data.meta.builtAt).toLocaleDateString()} from TTC Routes and Schedules (Toronto Open Data). Live times from the TTC’s GTFS-Realtime feed.
          Contains information licensed under the Open Government Licence – Toronto. Independent personal project, not an official TTC app.
        </p>
      </div>
    </div>
  );
}
