import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Data } from '../data';
import { fetchVehicles, FeedStatus, Vehicle } from '../live';
import { getSettings, useSettings } from '../settings';
import { FeedPill, Icon } from '../ui';

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#eab308'];
const STC: [number, number] = [43.77445, -79.2579];
const DOWNTOWN: [number, number] = [43.6532, -79.3832]; // neutral starting view before we know where you are
const NEAR_RADIUS = 600; // metres shown around you when the map opens
const GLIDE_MS = 4000; // how long a bus takes to slide to its new position

type Me = { lat: number; lon: number; acc: number };

export function MapView({ data, focus, openStop, active }: {
  data: Data; focus: { route?: string; stop?: string; n: number } | null; openStop: (id: string) => void; active: boolean;
}) {
  const s = useSettings();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<{ lines: L.LayerGroup; buses: L.LayerGroup; stops: L.LayerGroup; me: L.LayerGroup; places: L.LayerGroup } | null>(null);
  const [routes, setRoutes] = useState<string[]>(s.commuteRoutes);
  const [nearby, setNearby] = useState(true); // every bus in the current view
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const [updated, setUpdated] = useState(0);
  const [count, setCount] = useState(0);
  const [view, setView] = useState(0); // bumps when the map stops moving
  const [locMsg, setLocMsg] = useState('');
  const me = useRef<Me | null>(null);
  const buses = useRef(new Map<string, { marker: L.Marker; from: L.LatLng; to: L.LatLng; start: number; html: string }>());
  const raf = useRef(0);
  const lastFocus = useRef(0);
  const colorOf = (r: string) => COLORS[Math.max(0, routes.indexOf(r)) % COLORS.length];

  // ---- init map once ----
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: false }).setView(DOWNTOWN, 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'dark-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    layers.current = {
      lines: L.layerGroup().addTo(m), stops: L.layerGroup().addTo(m), places: L.layerGroup().addTo(m),
      buses: L.layerGroup().addTo(m), me: L.layerGroup().addTo(m),
    };
    map.current = m;
    let t: ReturnType<typeof setTimeout>;
    m.on('moveend', () => { drawStops(); clearTimeout(t); t = setTimeout(() => setView((v) => v + 1), 350); });
  }, []);

  // ---- Home (only once you've set it) and Scarborough Centre landmarks ----
  useEffect(() => {
    const g = layers.current?.places;
    if (!g) return;
    g.clearLayers();
    const place = (ll: [number, number], cls: string, emoji: string, label: string) =>
      L.marker(ll, {
        zIndexOffset: 2000, interactive: false,
        icon: L.divIcon({ className: 'place-icon', html: `<div class="place ${cls}"><span class="place-label">${label}</span><span class="place-pin"><em>${emoji}</em></span></div>`, iconSize: [0, 0], iconAnchor: [0, 0] }),
      }).addTo(g);
    if (s.home) L.circle([s.home.lat, s.home.lon], { radius: 120, color: '#60a5fa', weight: 2, fillColor: '#60a5fa', fillOpacity: 0.15, interactive: false }).addTo(g);
    L.circle(STC, { radius: 160, color: '#f43f5e', weight: 2, fillColor: '#f43f5e', fillOpacity: 0.15, interactive: false }).addTo(g);
    if (s.home) place([s.home.lat, s.home.lon], 'home', '🏠', 'Home');
    place(STC, 'stc', '🚉', 'Scarborough Centre');
    if (Math.abs(s.work.lat - STC[0]) + Math.abs(s.work.lon - STC[1]) > 0.002) place([s.work.lat, s.work.lon], 'stc', '🏢', 'Work');
  }, [s.home?.lat, s.home?.lon, s.work.lat, s.work.lon]);

  // ---- you: blue dot with radiating rings and the area around you ----
  function drawMe(p: Me) {
    const g = layers.current?.me;
    if (!g) return;
    g.clearLayers();
    const ll: [number, number] = [p.lat, p.lon];
    L.circle(ll, { radius: NEAR_RADIUS, color: '#60a5fa', weight: 1.5, dashArray: '6 6', fillColor: '#60a5fa', fillOpacity: 0.06, interactive: false }).addTo(g);
    if (p.acc > 25) L.circle(ll, { radius: p.acc, color: '#60a5fa', weight: 0, fillOpacity: 0.12, interactive: false }).addTo(g);
    L.marker(ll, {
      zIndexOffset: 3000, interactive: false,
      icon: L.divIcon({ className: 'me-icon', html: '<div class="me"><i></i><i></i><i></i><b></b></div>', iconSize: [0, 0], iconAnchor: [0, 0] }),
    }).addTo(g);
  }

  // ---- centre on you, showing about 600 m around ----
  function locate() {
    if (!navigator.geolocation) { setLocMsg('This browser can’t share your location'); return; }
    setLocMsg('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy };
        me.current = p;
        setLocMsg('');
        drawMe(p);
        const m = map.current;
        if (!m) return;
        m.invalidateSize();
        if (!m.getSize().x) return; // map not visible
        m.flyToBounds(L.latLng(p.lat, p.lon).toBounds(NEAR_RADIUS * 2), { duration: 0.8 });
      },
      (err) => {
        const home = getSettings().home;
        const where = home ? 'Home & Scarborough Centre' : 'downtown Toronto';
        setLocMsg(err.code === 1 ? `Location is off for this site · showing ${where}` : `Couldn’t find you · showing ${where}`);
        map.current?.invalidateSize();
        if (!map.current?.getSize().x) return;
        if (home) map.current.fitBounds(L.latLngBounds([[home.lat, home.lon], STC]), { padding: [60, 60] });
        else map.current.setView(DOWNTOWN, 14);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    );
  }

  // Each time the Map tab opens, jump to where you are (unless another screen asked to show something).
  useEffect(() => {
    if (!active) return;
    map.current?.invalidateSize();
    if (Date.now() - lastFocus.current > 2000) locate();
    if (!navigator.geolocation) return;
    // keep the blue dot following you while the map is open
    const id = navigator.geolocation.watchPosition(
      (pos) => { me.current = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy }; drawMe(me.current); },
      () => {}, { enableHighAccuracy: true, maximumAge: 10000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);

  // focus requests from other screens
  useEffect(() => {
    if (!focus || !map.current) return;
    lastFocus.current = Date.now();
    if (focus.route) { setRoutes((r) => (r.includes(focus.route!) ? r : [...r, focus.route!])); setNearby(false); }
    if (focus.stop) {
      const st = data.stopById.get(focus.stop);
      if (st) { map.current.setView([st.lat, st.lon], 17); setNearby(true); }
    } else if (focus.route) {
      const pts = (data.patternsByRoute.get(focus.route) || []).flatMap((p) => p.s.map((id) => data.stopById.get(id)).filter(Boolean).map((x) => [x!.lat, x!.lon] as [number, number]));
      if (pts.length) map.current.fitBounds(L.latLngBounds(pts), { padding: [30, 30] });
    }
  }, [focus?.n]);

  // Move every bus marker smoothly towards its latest reported position.
  function animate() {
    cancelAnimationFrame(raf.current);
    const step = () => {
      const t = performance.now();
      let moving = false;
      for (const b of buses.current.values()) {
        const k = Math.min(1, (t - b.start) / GLIDE_MS);
        if (k < 1) moving = true;
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // ease in-out
        b.marker.setLatLng([b.from.lat + (b.to.lat - b.from.lat) * e, b.from.lng + (b.to.lng - b.from.lng) * e]);
      }
      if (moving) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // ---- route lines for selected routes ----
  useEffect(() => {
    const g = layers.current?.lines;
    if (!g) return;
    g.clearLayers();
    for (const r of routes) {
      const pats = (data.patternsByRoute.get(r) || []).slice().sort((a, b) => b.n - a.n);
      const shown = new Set<string>();
      for (const p of pats) {
        const key = `${p.b}|${p.d}`;
        if (shown.has(key)) continue;
        shown.add(key);
        const pts = data.shapes[p.i]?.length ? data.shapes[p.i] : p.s.map((id) => data.stopById.get(id)).filter(Boolean).map((x) => [x!.lat, x!.lon] as [number, number]);
        L.polyline(pts, { color: colorOf(r), weight: 4, opacity: 0.5, interactive: false }).addTo(g);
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

  // ---- live buses: every bus in view ("All buses here") or the selected routes city-wide; every 15 s ----
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const m = map.current;
      if (!active || !m || document.visibilityState !== 'visible') return;
      try {
        let r;
        if (nearby) {
          const b = m.getBounds().pad(0.15);
          r = await fetchVehicles(undefined, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]);
        } else r = await fetchVehicles(routes);
        if (cancelled) return;
        setStatus(r.status); setUpdated(Date.now()); setCount(r.vehicles.length);
        draw(r.vehicles);
      } catch (e: any) {
        setStatus({ feed: 'vehicles', fetchedAt: '', feedTime: null, stale: false, error: e.message });
      }
    }
    function draw(vs: Vehicle[]) {
      const g = layers.current?.buses;
      if (!g) return;
      const seen = new Set<string>();
      const now = performance.now();
      for (const v of vs.slice(0, 700)) {
        seen.add(v.id);
        const label = data.routeById.get(v.route)?.short || v.route || '?';
        const mine = routes.includes(v.route);
        const color = mine ? colorOf(v.route) : '#64748b';
        const html = `<div class="bus ${mine ? '' : 'other'}" style="--c:${color}">${v.bearing != null ? `<i style="transform:rotate(${v.bearing}deg)"></i>` : ''}<span>${label}</span></div>`;
        const age = v.time ? Math.round(Date.now() / 1000 - v.time) : null;
        const dist = me.current ? Math.round(L.latLng(me.current.lat, me.current.lon).distanceTo([v.lat, v.lon])) : null;
        const popup = `<div class="popup"><strong>Route ${label} · ${data.routeById.get(v.route)?.long || ''}</strong><small>Bus ${v.label || v.id}${age !== null ? ` · seen ${age < 60 ? `${age}s` : `${Math.round(age / 60)} min`} ago` : ''}${dist !== null ? ` · ${dist < 1000 ? `${dist} m` : `${(dist / 1000).toFixed(1)} km`} from you` : ''}</small></div>`;
        const target = L.latLng(v.lat, v.lon);
        const ex = buses.current.get(v.id);
        if (ex) {
          // glide from where the marker is now to the newly reported position
          ex.from = ex.marker.getLatLng();
          ex.to = target;
          ex.start = now;
          if (ex.html !== html) { ex.marker.setIcon(L.divIcon({ className: 'bus-icon', html, iconSize: [34, 34], iconAnchor: [17, 17] })); ex.html = html; }
          ex.marker.setZIndexOffset(mine ? 1000 : 0);
          ex.marker.setPopupContent(popup);
        } else {
          const marker = L.marker(target, { icon: L.divIcon({ className: 'bus-icon', html, iconSize: [34, 34], iconAnchor: [17, 17] }), zIndexOffset: mine ? 1000 : 0 })
            .bindPopup(popup).addTo(g);
          buses.current.set(v.id, { marker, from: target, to: target, start: now, html });
        }
      }
      for (const [id, b] of buses.current) if (!seen.has(id)) { g.removeLayer(b.marker); buses.current.delete(id); }
      animate();
    }
    load();
    const id = setInterval(load, 15000);
    return () => { cancelled = true; clearInterval(id); };
  }, [routes.join(), nearby, active, nearby ? view : 0]);

  const toggle = (r: string) => setRoutes((rs) => (rs.includes(r) ? rs.filter((x) => x !== r) : [...rs, r]));
  const chipRoutes = [...new Set([...s.commuteRoutes, ...routes])];
  const goPlace = (ll: [number, number]) => map.current?.flyTo(ll, 16, { duration: 0.8 });

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <div className="map-top">
        <div className="map-chips">
          <button className={`mchip ${nearby ? 'on' : ''}`} onClick={() => setNearby(!nearby)}>All buses here</button>
          {chipRoutes.map((r) => (
            <button key={r} className={`mchip ${routes.includes(r) ? 'on' : ''}`} style={{ ['--c' as any]: colorOf(r) }} onClick={() => toggle(r)}>
              {data.routeById.get(r)?.short || r}
            </button>
          ))}
        </div>
        <div className="map-status">
          <FeedPill status={status} updated={updated} />
          <span className="pill muted">{count} bus{count === 1 ? '' : 'es'}{nearby ? ' in view' : ''}</span>
          {locMsg && <span className="pill warn">{locMsg}</span>}
        </div>
      </div>
      <div className="map-fabs">
        {s.home && <button className="fab small" onClick={() => goPlace([s.home!.lat, s.home!.lon])} aria-label="Show home">🏠</button>}
        <button className="fab small" onClick={() => goPlace(STC)} aria-label="Show Scarborough Centre">🚉</button>
        <button className="fab" onClick={locate} aria-label="Centre on me"><Icon name="locate" /></button>
      </div>
    </div>
  );
}
