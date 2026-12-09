import { ReactNode, useEffect, useState } from 'react';
import { Data } from './data';
import { FeedStatus } from './live';

export function useNow(intervalMs = 15000) {
  const [now, set] = useState(Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => set(Date.now() / 1000), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const EXPRESS = /^9\d\d$/;
export function RouteBadge({ data, route, branch, size = 'md' }: { data?: Data; route: string; branch?: string; size?: 'sm' | 'md' | 'lg' }) {
  const r = data?.routeById.get(route);
  const label = branch || r?.short || route;
  const express = EXPRESS.test(r?.short || route);
  const night = /^3\d\d$/.test(r?.short || route);
  const streetcar = r?.type === 0;
  return <span className={`badge ${size} ${express ? 'express' : night ? 'night' : streetcar ? 'streetcar' : ''}`}>{label}</span>;
}

export function Mins({ time, now, source }: { time: number; now: number; source?: 'live' | 'scheduled' }) {
  const m = Math.round((time - now) / 60);
  const txt = m <= 0 ? 'Now' : m < 60 ? `${m}` : new Date(time * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <span className={`mins ${source === 'scheduled' ? 'sched' : 'live'}`} title={source === 'scheduled' ? 'Timetable' : 'Live'}>
      {source === 'live' && <i className="pulse" />}
      <b>{txt}</b>
      {m > 0 && m < 60 && <small>min</small>}
    </span>
  );
}

export function FeedPill({ status, updated }: { status?: FeedStatus | null; updated?: number }) {
  const now = useNow(5000);
  if (!status) return <span className="pill muted">Connecting…</span>;
  if (status.error && !status.stale) return <span className="pill bad">Live feed offline · timetable only</span>;
  if (status.stale) return <span className="pill warn">Live feed delayed</span>;
  const age = updated ? Math.max(0, Math.round(now - updated / 1000)) : null;
  return <span className="pill ok"><i className="pulse" />Live{age !== null ? ` · ${age < 5 ? 'just now' : `${age}s ago`}` : ''}</span>;
}

export function Empty({ icon = '🚌', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <div className="spinner"><span />{label}</div>;
}

export const fmt = (sec: number) => new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function Icon({ name }: { name: 'home' | 'map' | 'search' | 'route' | 'star' | 'star-o' | 'back' | 'locate' | 'swap' | 'walk' | 'gear' | 'refresh' | 'pin' }) {
  const p: Record<string, ReactNode> = {
    home: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" />,
    map: <><path d="M9 4 3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5L9 4Z" /><path d="M9 4v13.5M15 6.5V20" /></>,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
    route: <><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8.5 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" /></>,
    star: <path fill="currentColor" d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" />,
    'star-o': <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" />,
    back: <path d="M15 5 8 12l7 7" />,
    locate: <><circle cx="12" cy="12" r="3.5" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" /><circle cx="12" cy="12" r="7" /></>,
    swap: <path d="M7 4v16m0 0-3.5-3.5M7 20l3.5-3.5M17 20V4m0 0-3.5 3.5M17 4l3.5 3.5" />,
    walk: <><circle cx="13" cy="4.5" r="1.8" /><path d="m9.5 21 2.5-7 3 3v5M8 12l2.5-4.5 3.5 1.5 2.5 3.5M12 14l-1-4" /></>,
    gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
    refresh: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" />,
    pin: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></>,
  };
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{p[name]}</svg>;
}
