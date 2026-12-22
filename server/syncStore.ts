// The account's data on the server, and how a device's changes are merged in.
//
// Every row the server keeps carries `_rev`, a number that grows with each
// change. A device sends the rows it changed since its last sync plus the last
// rev it saw, and gets back only the rows changed after that rev. So a sync
// stays small however many cards and books the account holds; chapter texts
// are kept under their own keys and never travel with it.

import type { ChapterText, Settings } from '../types';
import { migrateTexts } from '../services/library.js';
import { newerSettings } from '../services/settingsSync.js';
import { studyLogKey } from '../services/syncState.js';
import { mergeRow } from '../services/rowMerge.js';
import { emptiedRow } from '../services/removedRows.js';

export const STORE_VERSION = 2;
export const ROW_TABLES = ['decks', 'cards', 'sources', 'chapters', 'occurrences', 'knownWords', 'speechAttempts', 'notes', 'practice', 'themeExercises', 'studyLessons', 'podcastEpisodes'] as const;
export type RowTable = (typeof ROW_TABLES)[number];

type Row = { id: string; updatedAt?: string; isDeleted?: boolean; _rev?: number; [key: string]: any };

export interface StoreData {
  version: typeof STORE_VERSION;
  storeId: string; // changes when the data starts over (a new database)
  rev: number;
  decks: Row[];
  cards: Row[];
  sources: Row[];
  chapters: Row[];
  occurrences: Row[];
  knownWords: Row[];
  speechAttempts: Row[];
  notes: Row[];
  practice: Row[];
  themeExercises: Row[];
  studyLessons: Row[];
  podcastEpisodes: Row[];
  studyHistory: any[];
  userProfile: any | null;
  userAchievements: any[];
  settings?: any;
}

// What a device sends, and what it gets back.
export interface SyncChanges {
  decks?: Row[];
  cards?: Row[];
  sources?: Row[];
  chapters?: Row[];
  occurrences?: Row[];
  knownWords?: Row[];
  speechAttempts?: Row[];
  notes?: Row[];
  practice?: Row[];
  themeExercises?: Row[];
  studyLessons?: Row[];
  podcastEpisodes?: Row[];
  studyHistory?: any[];
  userProfile?: any;
  userAchievements?: any[];
  settings?: Partial<Settings>;
}

// Sound data recorded or fetched on one device stays there: it would make
// every sync heavy. Cards keep links to dictionary sound files.
export const isLocalAudio = (src: unknown) => typeof src === 'string' && /^(data|blob):/i.test(src);
const withoutLocalAudio = (card: Row): Row => {
  if (!isLocalAudio(card.audioSrc)) return card;
  const { audioSrc: _audio, ...rest } = card;
  return rest as Row;
};

const emptyStore = (storeId: string): StoreData => ({
  version: STORE_VERSION, storeId, rev: 0,
  decks: [], cards: [], sources: [], chapters: [], occurrences: [], knownWords: [], speechAttempts: [], notes: [], practice: [], themeExercises: [], studyLessons: [], podcastEpisodes: [],
  studyHistory: [], userProfile: null, userAchievements: [],
});

// JSON with sorted keys and without `_rev`, to tell whether two versions of a
// row hold the same data.
export const canonical = (value: unknown): string => JSON.stringify(value, (key, v) => {
  if (key === '_rev') return undefined;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return Object.keys(v).sort().reduce((o, k) => { o[k] = v[k]; return o; }, {} as Record<string, unknown>);
  }
  return v;
});

// Data saved before revs existed (cards, decks and texts with their chunks in
// one record) becomes the current shape: texts move into the library and
// their chunks out of the record, sound data is dropped, and every row gets a
// rev of its own so the first download can come in pages.
export const upgradeStore = (data: any, newId: () => string): { store: StoreData; chapterTexts: ChapterText[] } => {
  if (data && data.version === STORE_VERSION) {
    // Tables added since the store was saved start empty.
    for (const table of ROW_TABLES) if (!Array.isArray(data[table])) data[table] = [];
    return { store: data as StoreData, chapterTexts: [] };
  }
  const old = data && typeof data === 'object' ? data : {};
  const store = emptyStore(newId());
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  store.decks = arr(old.decks);
  store.cards = arr(old.cards).map(withoutLocalAudio);
  const migrated = migrateTexts(arr(old.texts), store.decks as any, store.cards as any);
  store.sources = migrated.sources as Row[];
  store.chapters = migrated.chapters as Row[];
  store.occurrences = migrated.occurrences as Row[];
  store.studyHistory = arr(old.studyHistory).map((log: any) => { const { id: _deviceId, ...rest } = log || {}; return rest; });
  store.userProfile = old.userProfile || null;
  store.userAchievements = arr(old.userAchievements);
  store.settings = old.settings;
  const stamp = (item: any) => { item._rev = ++store.rev; };
  for (const table of ROW_TABLES) store[table].forEach(stamp);
  store.studyHistory.forEach(stamp);
  store.userAchievements.forEach(stamp);
  if (store.userProfile) stamp(store.userProfile);
  if (store.settings) stamp(store.settings);
  return { store, chapterTexts: migrated.chapterTexts };
};

// One row from each side (services/rowMerge, shared with the devices).
export { mergeRow };

const time = (iso?: string) => new Date(iso || 0).getTime() || 0;

// The profile: the name and the "about me" come from the newer edit. Fields
// of profiles saved before 7.9.0 (points, goals, streak) stay as they were.
export const mergeProfiles = (clientP: any, cloudP: any): any => {
  if (!clientP || !cloudP) return clientP || cloudP || null;
  const newer = time(clientP.profileLastUpdated) >= time(cloudP.profileLastUpdated) ? clientP : cloudP;
  const { _rev: _ignored, ...base } = cloudP;
  return {
    ...base,
    id: clientP.id ?? cloudP.id,
    firstName: newer.firstName,
    lastName: newer.lastName,
    bio: newer.bio,
    profileLastUpdated: newer.profileLastUpdated,
  };
};

// Items whose stored version is exactly what the device sent: it has them
// already, so they are not sent back.
export interface Echo {
  rows: Set<string>; // `${table}:${id}`
  logs: Set<string>;
  achievements: Set<string>;
  profile: boolean;
  settings: boolean;
}

const strip = <T extends Record<string, any>>(item: T): T => {
  const { _rev: _ignored, ...rest } = item;
  return rest as T;
};

// Merges a device's changes into the store, giving every item that changed a
// new rev.
// A device whose clock runs ahead would win every conflict ("the newer edit
// wins") until real time caught up. An edit is never later than the
// server's clock, give or take a few minutes.
export const CLOCK_SLACK_MS = 5 * 60 * 1000;
const TIMES = ['updatedAt', 'contentAt', 'ratedAt', 'scheduledAt', 'lastReviewed']; // all but the first: cards (services/cardSchedule)
const notInFuture = (row: Row, now: number): Row => {
  const ahead = TIMES.filter(field => row[field] && time(row[field]) > now + CLOCK_SLACK_MS);
  if (ahead.length === 0) return row;
  const at = new Date(now).toISOString();
  return { ...row, ...Object.fromEntries(ahead.map(field => [field, at])) };
};

// Deleted rows keep nothing of what they held (services/removedRows). Rows
// deleted before that rule are emptied here, once, and go back to the
// devices with a new rev so their copies are emptied too.
export const emptyDeletedRows = (store: StoreData): number => {
  let emptied = 0;
  for (const table of ROW_TABLES) {
    const rows = store[table];
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i]?.isDeleted) continue;
      const row = strip(rows[i]);
      const empty = emptiedRow(table, row);
      if (empty === row || canonical(empty) === canonical(row)) continue;
      rows[i] = { ...empty, _rev: ++store.rev };
      emptied++;
    }
  }
  return emptied;
};

// A sync that sends nothing: no row, log, profile or settings.
export const hasNoChanges = (changes: unknown): boolean =>
  !changes || typeof changes !== 'object'
  || Object.values(changes as Record<string, unknown>).every(v => v == null || (Array.isArray(v) && v.length === 0));

export const applyChanges = (store: StoreData, changes: SyncChanges | undefined, now: number = Date.now()): Echo => {
  const echo: Echo = { rows: new Set(), logs: new Set(), achievements: new Set(), profile: false, settings: false };
  emptyDeletedRows(store);
  if (!changes || typeof changes !== 'object') return echo;

  for (const table of ROW_TABLES) {
    const incoming = changes[table];
    if (!Array.isArray(incoming) || incoming.length === 0) continue;
    const rows = store[table];
    const at = new Map<string, number>();
    rows.forEach((r, i) => at.set(r.id, i));
    for (const raw of incoming) {
      if (!raw || typeof raw.id !== 'string' || !raw.id) continue;
      const sent = strip(table === 'cards' ? withoutLocalAudio(raw) : raw);
      const client = notInFuture(sent, now);
      const i = at.get(client.id);
      const cloud = i === undefined ? undefined : rows[i];
      const merged = emptiedRow(table, mergeRow(table, cloud && strip(cloud), client));
      const same = cloud !== undefined && canonical(merged) === canonical(cloud);
      // Only a row the device holds as it is now needs no answer.
      const held = canonical(merged) === canonical(sent);
      // A row whose edit lost to the stored copy must still go back to the
      // device: it already counts what it sent as confirmed, and the stored
      // copy's old rev lies before its `since`, so without a new rev the two
      // ends would disagree for good (a slow clock losing a review, say).
      if (!same || !held) {
        merged._rev = ++store.rev;
        if (i === undefined) { at.set(client.id, rows.length); rows.push(merged); } else rows[i] = merged;
      }
      if (held) echo.rows.add(`${table}:${client.id}`);
    }
  }

  if (Array.isArray(changes.studyHistory) && changes.studyHistory.length > 0) {
    const have = new Set(store.studyHistory.map(studyLogKey));
    for (const log of changes.studyHistory) {
      if (!log || typeof log.cardId !== 'string') continue;
      const key = studyLogKey(log);
      echo.logs.add(key);
      if (have.has(key)) continue;
      have.add(key);
      const { id: _deviceId, ...rest } = log;
      store.studyHistory.push({ ...strip(rest), _rev: ++store.rev });
    }
  }

  if (Array.isArray(changes.userAchievements)) {
    const have = new Set(store.userAchievements.map(a => a.achievementId));
    for (const a of changes.userAchievements) {
      if (!a || typeof a.achievementId !== 'string') continue;
      echo.achievements.add(a.achievementId);
      if (have.has(a.achievementId)) continue;
      have.add(a.achievementId);
      store.userAchievements.push({ ...strip(a), _rev: ++store.rev });
    }
  }

  if (changes.userProfile && typeof changes.userProfile === 'object') {
    const client = strip(changes.userProfile);
    const merged = mergeProfiles(client, store.userProfile && strip(store.userProfile));
    if (!store.userProfile || canonical(merged) !== canonical(store.userProfile)) {
      store.userProfile = { ...merged, _rev: ++store.rev };
    }
    echo.profile = canonical(store.userProfile) === canonical(client);
  }

  if (changes.settings && typeof changes.settings === 'object') {
    const client = strip(changes.settings as Record<string, any>);
    const merged = newerSettings(client, store.settings && strip(store.settings));
    if (merged && (!store.settings || canonical(merged) !== canonical(store.settings))) {
      store.settings = { ...merged, _rev: ++store.rev };
    }
    echo.settings = !!store.settings && canonical(store.settings) === canonical(newerSettings(client, null));
  }

  return echo;
};

export interface ChangesPage {
  changes: SyncChanges;
  rev: number; // what the device sends as `since` next time
  more: boolean; // another page waits
}

// Everything changed after `since`, oldest first, at most `limit` items per
// page; items the device just sent itself are left out.
export const changesSince = (store: StoreData, since: number, echo: Echo | null, limit = 500): ChangesPage => {
  type Item = { rev: number; put: (c: SyncChanges) => void };
  const items: Item[] = [];
  for (const table of ROW_TABLES) {
    for (const row of store[table]) {
      if ((row._rev || 0) <= since || echo?.rows.has(`${table}:${row.id}`)) continue;
      items.push({ rev: row._rev || 0, put: c => { (c[table] ||= []).push(strip(row)); } });
    }
  }
  for (const log of store.studyHistory) {
    if ((log._rev || 0) <= since || echo?.logs.has(studyLogKey(log))) continue;
    items.push({ rev: log._rev || 0, put: c => { (c.studyHistory ||= []).push(strip(log)); } });
  }
  for (const a of store.userAchievements) {
    if ((a._rev || 0) <= since || echo?.achievements.has(a.achievementId)) continue;
    items.push({ rev: a._rev || 0, put: c => { (c.userAchievements ||= []).push(strip(a)); } });
  }
  const p = store.userProfile;
  if (p && (p._rev || 0) > since && !echo?.profile) items.push({ rev: p._rev || 0, put: c => { c.userProfile = strip(p); } });
  const s = store.settings;
  if (s && (s._rev || 0) > since && !echo?.settings) items.push({ rev: s._rev || 0, put: c => { c.settings = strip(s); } });

  items.sort((a, b) => a.rev - b.rev);
  const page = items.slice(0, Math.max(1, limit));
  const changes: SyncChanges = {};
  page.forEach(item => item.put(changes));
  const more = items.length > page.length;
  return { changes, rev: more ? page[page.length - 1].rev : store.rev, more };
};

// What the account's record is made of: each table's (and the study log's,
// profile's, ...) share of its bytes, with its rows and deleted rows
// (tombstones). The usage page shows it, so a change of how the record is
// stored can go by what actually takes the room.
export interface RecordPart { name: string; bytes: number; rows: number; deleted: number }
export const recordBreakdown = (data: Record<string, unknown> | null | undefined): RecordPart[] => {
  if (!data || typeof data !== 'object') return [];
  const encoder = new TextEncoder();
  const parts: RecordPart[] = [];
  for (const [name, value] of Object.entries(data)) {
    const json = JSON.stringify(value);
    if (json === undefined) continue;
    const list = Array.isArray(value) ? value as Row[] : null;
    parts.push({
      name,
      bytes: encoder.encode(json).length,
      rows: list ? list.length : 0,
      deleted: list ? list.filter(r => r && (r as Row).isDeleted).length : 0,
    });
  }
  return parts.sort((a, b) => b.bytes - a.bytes);
};
