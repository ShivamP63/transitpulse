import { useEffect, useState } from 'react';
import { PRIORITY, Point } from './data';

export type Place = Point & { label: string };
export type Settings = {
  home: Place | null; // null until the user sets it on their own device
  work: Place;
  maxWalk: number;
  commuteRoutes: string[];
  favourites: string[]; // stop ids
  recents: string[]; // stop ids
  direction: 'toWork' | 'toHome' | 'auto';
};

export const DEFAULTS: Settings = {
  // No home by default: each person sets their own in Settings, saved only on their device.
  home: null,
  // A neutral default destination (a major TTC hub) until the user sets their own work place.
  work: { lat: 43.7745, lon: -79.258, label: 'Work · Scarborough Centre' },
  maxWalk: 600,
  commuteRoutes: [...PRIORITY],
  favourites: ['14766'],
  recents: [],
  direction: 'auto',
};

const KEY = 'transitpulse.settings.v2';
type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate({ ...DEFAULTS, ...JSON.parse(raw) } as Settings);
  } catch { /* ignore */ }
  return DEFAULTS;
}
// Older versions shipped a built-in home area and a named workplace; drop those defaults.
const OLD_DEFAULT_HOME = { lat: 43.797, lon: -79.227 };
function migrate(s: Settings): Settings {
  const out = { ...s };
  if (out.home && out.home.lat === OLD_DEFAULT_HOME.lat && out.home.lon === OLD_DEFAULT_HOME.lon) out.home = null;
  if (out.work?.label?.startsWith('Walmart')) out.work = { ...out.work, label: out.work.label.replace(/^Walmart/, 'Work') };
  return out;
}
let current = read();

export function getSettings() { return current; }
export function updateSettings(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
  const p = typeof patch === 'function' ? patch(current) : patch;
  current = { ...current, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* ignore */ }
  listeners.forEach((l) => l(current));
}
export function useSettings(): Settings {
  const [s, set] = useState(current);
  useEffect(() => { listeners.add(set); return () => { listeners.delete(set); }; }, []);
  return s;
}
export function toggleFavourite(stopId: string) {
  updateSettings((s) => ({ favourites: s.favourites.includes(stopId) ? s.favourites.filter((x) => x !== stopId) : [stopId, ...s.favourites] }));
}
export function addRecent(stopId: string) {
  updateSettings((s) => ({ recents: [stopId, ...s.recents.filter((x) => x !== stopId)].slice(0, 8) }));
}

export const hasHome = (s: Settings): s is Settings & { home: Place } => s.home !== null;

export type GeoResult = { lat: number; lon: number; label: string; detail: string };
// Address search (OpenStreetMap Nominatim), limited to the Toronto area.
export async function searchAddress(q: string): Promise<GeoResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=ca&viewbox=-79.64,43.86,-79.11,43.58&bounded=1&addressdetails=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Address search is unavailable right now');
  const rows: any[] = await res.json();
  return rows.map((r) => {
    const a = r.address || {};
    const street = [a.house_number, a.road].filter(Boolean).join(' ');
    return { lat: Number(r.lat), lon: Number(r.lon), label: street || r.name || r.display_name.split(',')[0], detail: r.display_name.split(',').slice(1, 4).join(',').trim() };
  });
}
