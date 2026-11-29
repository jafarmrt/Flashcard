// Words played to the learner today (the podcast, driving mode's card
// review), so the next podcast picks other words. Kept on this device only,
// for today only: a synced row for every word heard each day grew the
// account's record by tens of rows a day for what matters until midnight.

import { dayString } from './calendar';

const KEY = 'lc_heard';
export interface HeardDay { day: string; ids: string[] }

export const withHeard = (kept: HeardDay | null, cardIds: string[], day: string): HeardDay => ({
  day,
  ids: [...new Set([...(kept?.day === day ? kept.ids : []), ...cardIds])],
});

const read = (): HeardDay | null => {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || 'null');
    return parsed && typeof parsed.day === 'string' && Array.isArray(parsed.ids) ? parsed : null;
  } catch {
    return null;
  }
};

export const heardToday = (now: Date = new Date()): Set<string> => {
  const kept = read();
  return new Set(kept?.day === dayString(now) ? kept.ids : []);
};

export const noteHeard = (cardIds: string[], now: Date = new Date()): void => {
  if (cardIds.length === 0) return;
  try { localStorage.setItem(KEY, JSON.stringify(withHeard(read(), cardIds, dayString(now)))); } catch { /* full or private */ }
};
