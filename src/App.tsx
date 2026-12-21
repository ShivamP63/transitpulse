import { useCallback, useEffect, useState } from 'react';
import { Data, loadData } from './data';
import { Icon, Spinner } from './ui';
import { Commute } from './views/Commute';
import { MapView } from './views/MapView';
import { Plan, PlanEnd, stopPlace } from './views/Plan';
import { RoutePage } from './views/RoutePage';
import { Search } from './views/Search';
import { SettingsSheet } from './views/SettingsSheet';
import { StopPage } from './views/StopPage';

type Tab = 'commute' | 'map' | 'search' | 'plan';
type Overlay = { kind: 'stop'; id: string } | { kind: 'route'; id: string } | { kind: 'settings' };

export function App() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(location.search).get('tab');
    return t === 'map' || t === 'search' || t === 'plan' ? t : 'commute';
  });
  const [stack, setStack] = useState<Overlay[]>([]);
  const [mapFocus, setMapFocus] = useState<{ route?: string; stop?: string; n: number } | null>(null);
  const [from, setFrom] = useState<PlanEnd | null>(null);
  const [to, setTo] = useState<PlanEnd | null>(null);

  useEffect(() => { loadData().then(setData).catch((e) => setError(e.message)); }, []);

  // Android back button closes overlays first
  useEffect(() => {
    const onPop = () => setStack((s) => s.slice(0, -1));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const push = useCallback((o: Overlay) => { history.pushState({ o: true }, ''); setStack((s) => [...s, o]); }, []);
  const back = useCallback(() => history.back(), []);
  const go = (t: Tab) => { if (stack.length) { history.go(-stack.length); setStack([]); } setTab(t); window.scrollTo(0, 0); };

  const openStop = useCallback((id: string) => push({ kind: 'stop', id }), [push]);
  const openRoute = useCallback((id: string) => push({ kind: 'route', id }), [push]);
  const showOnMap = (f: { route?: string; stop?: string }) => { go('map'); setMapFocus({ ...f, n: Date.now() }); };

  if (error) return <div className="boot"><h1>TransitPulse</h1><p>Couldn’t load TTC data: {error}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  if (!data) return <div className="boot"><div className="transit-wordmark"><span className="transit-symbol" aria-hidden="true"><i/><i/><i/></span>TransitPulse</div><Spinner label="Loading TTC routes…" /></div>;

  const top = stack[stack.length - 1];
  return (
    <div className="app">
      <header className="transit-header"><div className="transit-wordmark"><span className="transit-symbol" aria-hidden="true"><i/><i/><i/></span>TransitPulse</div><span className="transit-city">TORONTO · TTC</span></header>
      <main className={top && top.kind !== 'settings' ? 'hidden' : ''}>
        <section hidden={tab !== 'commute'}>{tab === 'commute' && <Commute data={data} openStop={openStop} openSettings={() => push({ kind: 'settings' })} />}</section>
        <section hidden={tab !== 'map'} className="map-section"><MapView data={data} focus={mapFocus} openStop={openStop} active={tab === 'map' && !top} /></section>
        <section hidden={tab !== 'search'}>{tab === 'search' && <Search data={data} openStop={openStop} openRoute={openRoute} />}</section>
        <section hidden={tab !== 'plan'}><Plan data={data} from={from} to={to} setFrom={setFrom} setTo={setTo} openStop={openStop} /></section>
      </main>

      {top?.kind === 'stop' && (
        <StopPage key={top.id} data={data} stopId={top.id} onBack={back} openRoute={openRoute}
          planFrom={(id) => { setFrom(stopPlace(data, id)); go('plan'); }}
          planTo={(id) => { setTo(stopPlace(data, id)); go('plan'); }}
          showOnMap={(id) => showOnMap({ stop: id })} />
      )}
      {top?.kind === 'route' && <RoutePage key={top.id} data={data} routeId={top.id} onBack={back} openStop={openStop} showOnMap={(r) => showOnMap({ route: r })} />}
      {top?.kind === 'settings' && <SettingsSheet data={data} onClose={back} />}

      <nav className="tabs" aria-label="Main navigation">
        {([['commute', 'home', 'Commute'], ['map', 'map', 'Map'], ['search', 'search', 'Search'], ['plan', 'route', 'Plan']] as const).map(([t, icon, label]) => (
          <button key={t} className={tab === t && (!top || top.kind === 'settings') ? 'on' : ''} aria-current={tab === t && (!top || top.kind === 'settings') ? 'page' : undefined} onClick={() => go(t)}>
            <Icon name={icon} /><span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
