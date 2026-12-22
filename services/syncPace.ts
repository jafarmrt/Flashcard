// File: /services/syncPace.ts
// When the next automatic sync may start.
//
// Every sync that carries a change makes the server read and write the whole
// account record, and the storage has a monthly limit (it ran out on
// 2026-11-30). A drive or a lesson changes something every few seconds, so at
// one sync per 20 seconds an hour of it cost 64-76 MB. Within a sitting
// nobody waits for the changes on another device: they are safe on this one,
// and leaving the screen or the app sends them at once.

const SETTLE_MS = 2_000; // after the last change, so a burst goes together
export const AUTO_SYNC_GAP_MS = 20_000;
export const SITTING_SYNC_GAP_MS = 5 * 60_000;

// Screens where one sits for a while and every step is saved. (Not the
// podcast: it saves only on a pause and at a new section, and an episode is
// often made on one device to be heard on another.)
const SITTINGS = new Set(['READER', 'STUDY', 'LESSON', 'DRIVING', 'PRACTICE']);
export const isSitting = (view: string): boolean => SITTINGS.has(view);

// How long to wait from `now`, with the sync before tried at `lastTry`.
export const autoSyncWait = (now: number, lastTry: number, sitting: boolean): number =>
  Math.max(SETTLE_MS, lastTry + (sitting ? SITTING_SYNC_GAP_MS : AUTO_SYNC_GAP_MS) - now);
