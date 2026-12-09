import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Data } from '../data';
import { fetchVehicles, FeedStatus, Vehicle } from '../live';
import { useSettings } from '../settings';
import { FeedPill, Icon } from '../ui';

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#eab308'];

export function MapView({ data, focus, openStop, active }: {
  data: Data; focus: { route?: string; stop?: string; n: number } | null; openStop: (id: string) => void; active: boolean;
}) {
  const s = useSettings();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<{ lines: L.LayerGroup; buses: L.LayerGroup; stops: L.LayerGroup; me: L.LayerGroup } | null>(null);
  const [routes, setRoutes] = useState<string[]>(s.commuteRoutes);
  const [all, setAll] = useState(false);
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const [updated, setUpdated] = useState(0);
  const [count, setCount] = useState(0);
  const colorOf = (r: string) => COLORS[Math.max(0, routes.indexOf(r)) % COLORS.length];

  // init map once
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true }).setView([43.785, -79.24], 13);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19, subdomains: 'abcd',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
    }).addTo(m);
    layers.current = { lines: L.layerGroup().addTo(m), stops: L.layerGroup().addTo(m), buses: L.layerGroup().addTo(m), me: L.layerGroup().addTo(m) };
    map.current = m;
    m.on('moveend zoomend', () => drawStops());
  }, []);

  useEffect(() => { if (active) setTimeout(() => map.current?.invalidateSize(), 50); }, [active]);

  // focus from other screens
  useEffect(() => {
    if (!focus || !map.current) return;
    if (focus.route) { setAll(false); setRoutes((r) => (r.includes(focus.route!) ? r : [...r, focus.route!])); }
    if (focus.stop) {
      const st = data.stopById.get(focus.stop);
      if (st) map.current.setView([st.lat, st.lon], 17);
    } else if (focus.route) {
      const pts = (data.patternsByRoute.get(focus.route) || []).flatMap((p) => p.s.map((id) => data.stopById.get(id)).filter(Boolean).map((x) => [x!.lat, x!.lon] as [number, number]));
      if (pts.length) map.current.fitBounds(L.latLngBounds(pts), { padding: [30, 30] });
    }
  }, [focus?.n]);

  // route lines
  useEffect(() => {
    const g = layers.current?.lines;
    if (!g) return;
    g.clearLayers();
    for (const r of routes) {
      const pats = (data.patternsByRoute.get(r) || []).sort((a, b) => b.n - a.n);
      const shown = new Set<string>();
      for (const p of pats) {
        const key = `${p.b}|${p.d}`;
        if (shown.has(key)) continue;
        shown.add(key);
        const pts = data.shapes[p.i]?.length ? data.shapes[p.i] : p.s.map((id) => data.stopById.get(id)).filter(Boolean).map((x) => [x!.lat, x!.lon] as [number, number]);
        L.polyline(pts, { color: colorOf(r), weight: 4, opacity: 0.55 }).addTo(g);
      }
    }
  }, [routes.join()]);

  function drawStops() {
    const m = map.current, g = layers.current?.stops;
    if (!m || !g) return;
    g.clearLayers();
    if (m.getZoom() < 16) return;
    const b = m.getBounds();
    let n = 0;
    for (const st of data.stops) {
      if (!b.contains([st.lat, st.lon])) continue;
      if (++n > 250) break;
      const mk = L.circleMarker([st.lat, st.lon], { radius: 6, color: '#e2e8f0', weight: 2, fillColor: '#0f172a', fillOpacity: 1 });
      const div = document.createElement('div');
      div.className = 'popup';
      div.innerHTML = `<strong></strong><small></small><button>Next buses</button>`;
      div.querySelector('strong')!.textContent = st.name;
      div.querySelector('small')!.textContent = `#${st.code || st.id} · ${st.routes.join(', ')}`;
      div.querySelector('button')!.onclick = () => openStop(st.id);
      mk.bindPopup(div).addTo(g);
    }
  }

  // vehicles, refreshed every 15 s while the map is visible
  useEffect(() => {
    let stop = false;
    async function load() {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const r = await fetchVehicles(all ? undefined : routes);
        if (stop) return;
        setStatus(r.status); setUpdated(Date.now()); setCount(r.vehicles.length);
        draw(r.vehicles);
      } catch (e: any) {
        setStatus({ feed: 'vehicles', fetchedAt: '', feedTime: null, stale: false, error: e.message });
      }
    }
    function draw(vs: Vehicle[]) {
      const g = layers.current?.buses;
      if (!g) return;
      g.clearLayers();
      for (const v of vs) {
        const label = data.routeById.get(v.route)?.short || v.route || '?';
        const color = routes.includes(v.route) ? colorOf(v.route) : '#64748b';
        const rot = v.bearing ?? null;
        const icon = L.divIcon({
          className: 'bus-icon',
          html: `<div class="bus" style="--c:${color}">${rot !== null ? `<i style="transform:rotate(${rot}deg)"></i>` : ''}<span>${label}</span></div>`,
          iconSize: [34, 34], iconAnchor: [17, 17],
        });
        const age = v.time ? Math.round(Date.now() / 1000 - v.time) : null;
        L.marker([v.lat, v.lon], { icon, zIndexOffset: routes.includes(v.route) ? 1000 : 0 })
          .bindPopup(`<div class="popup"><strong>Route ${label}</strong><small>Bus ${v.label || v.id}${age !== null ? ` · seen ${age < 60 ? `${age}s` : `${Math.round(age / 60)} min`} ago` : ''}</small></div>`)
          .addTo(g);
      }
    }
    load();
    const id = setInterval(load, 15000);
    return () => { stop = true; clearInterval(id); };
  }, [routes.join(), all, active]);

  const locate = () => {
    navigator.geolocation?.getCurrentPosition((pos) => {
      const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
      const g = layers.current!.me;
      g.clearLayers();
      L.circle(ll, { radius: pos.coords.accuracy, color: '#60a5fa', weight: 1, fillOpacity: 0.12 }).addTo(g);
      L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: '#3b82f6', fillOpacity: 1 }).addTo(g);
      map.current?.setView(ll, 16);
    }, () => alert('Location is off. Allow location for this site in Chrome settings.'), { enableHighAccuracy: true, timeout: 10000 });
  };

  const toggle = (r: string) => setRoutes((rs) => (rs.includes(r) ? rs.filter((x) => x !== r) : [...rs, r]));
  const chipRoutes = [...new Set([...s.commuteRoutes, ...routes])];

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <div className="map-top">
        <div className="map-chips">
          <button className={`mchip ${all ? 'on' : ''}`} onClick={() => setAll(!all)}>All buses</button>
          {chipRoutes.map((r) => (
            <button key={r} className={`mchip ${routes.includes(r) ? 'on' : ''}`} style={{ ['--c' as any]: colorOf(r) }} onClick={() => toggle(r)}>
              {data.routeById.get(r)?.short || r}
            </button>
          ))}
        </div>
        <div className="map-status"><FeedPill status={status} updated={updated} /><span className="pill muted">{count} buses</span></div>
      </div>
      <button className="fab" onClick={locate} aria-label="My location"><Icon name="locate" /></button>
    </div>
  );
}
