import { useEffect, useState } from 'react';
import { PRIORITY, Point } from './data';

export type Place = Point & { label: string };
export type Settings = {
  home: Place;
  work: Place;
  maxWalk: number;
  commuteRoutes: string[];
  favourites: string[]; // stop ids
  recents: string[]; // stop ids
  direction: 'toWork' | 'toHome' | 'auto';
};

export const DEFAULTS: Settings = {
  home: { lat: 43.797, lon: -79.227, label: 'Home' },
  work: { lat: 43.7745, lon: -79.258, label: 'Walmart · Scarborough Centre' },
  maxWalk: 600,
  commuteRoutes: [...PRIORITY],
  favourites: ['4701', '4706', '14766'],
  recents: [],
  direction: 'auto',
};

const KEY = 'transitpulse.settings.v2';
type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULTS, ...JSON.parse(raw) } as Settings;
      // move the old default (the bus stop) to the house itself
      if (s.home.lat === 43.798171 && s.home.lon === -79.22806) s.home = DEFAULTS.home;
      return s;
    }
  } catch { /* ignore */ }
  return DEFAULTS;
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
