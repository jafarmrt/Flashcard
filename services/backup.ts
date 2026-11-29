// File: /services/backup.ts
// A full backup of the account in one JSON file, and putting it back.
//
// The CSV export holds the cards' content only: no schedule, no review
// history, books, notes or known words, and importing it made new cards. A
// deletion reaches every device and stays, so a wrong tap had no way back.
// This file holds everything the account syncs, plus the chapter texts.
//
// Restoring adds; it never deletes or overwrites. A row that is here and not
// deleted stays as it is. A row that is missing or deleted here comes back
// under a new id (references to it follow): a deleted row stays deleted
// wherever it is synced, so the old id could not come back. Settings and
// the profile come back only where this device has none of its own.

import type { PodcastEpisode, Chapter, ChapterText, Deck, Flashcard, KnownWord, Occurrence, PracticeAnswer, SavedStudyLesson, SavedThemeExercise, Settings, Source, SpeechAttempt, StudyLog, TextNote, UserProfile } from '../types';
import { SYNC_TABLES, type SyncTable } from './syncClient';
import { studyLogKey } from './syncState';

export const BACKUP_FORMAT = 1;

type Row = { id: string; isDeleted?: boolean; updatedAt?: string; [key: string]: any };

export interface BackupData {
  decks: Deck[];
  cards: Flashcard[];
  sources: Source[];
  chapters: Chapter[];
  occurrences: Occurrence[];
  knownWords: KnownWord[];
  speechAttempts: SpeechAttempt[];
  notes: TextNote[];
  practice: PracticeAnswer[];
  themeExercises?: SavedThemeExercise[];
  studyLessons?: SavedStudyLesson[];
  podcastEpisodes?: PodcastEpisode[];
  studyHistory: StudyLog[];
  chapterTexts: ChapterText[];
  settings?: Partial<Settings>; // without the keys (settingsSync toSyncedSettings)
  profile?: UserProfile | null;
}

export interface Backup {
  app: 'lingua-cards';
  format: number;
  version: string; // the app's version that made it
  exportedAt: string;
  data: BackupData;
}

export class BackupError extends Error {}

// Rows deleted here are left out: the file is what the account holds now.
export const makeBackup = (local: BackupData, version: string, now: Date = new Date()): Backup => {
  const alive = <T extends Row>(rows: T[]) => rows.filter(r => !r.isDeleted);
  return {
    app: 'lingua-cards',
    format: BACKUP_FORMAT,
    version,
    exportedAt: now.toISOString(),
    data: {
      decks: alive(local.decks),
      cards: alive(local.cards).map(c => (typeof c.audioSrc === 'string' && c.audioSrc.startsWith('blob:') ? { ...c, audioSrc: undefined } : c)),
      sources: alive(local.sources),
      chapters: alive(local.chapters),
      occurrences: alive(local.occurrences),
      knownWords: alive(local.knownWords),
      speechAttempts: alive(local.speechAttempts),
      notes: alive(local.notes),
      practice: alive(local.practice || []),
      themeExercises: alive(local.themeExercises || []),
      studyLessons: alive(local.studyLessons || []),
      podcastEpisodes: alive(local.podcastEpisodes || []),
      studyHistory: local.studyHistory.map(({ id: _deviceId, ...log }) => log),
      chapterTexts: local.chapterTexts.map(({ uploaded: _u, ...t }) => t),
      ...(local.settings ? { settings: local.settings } : {}),
      ...(local.profile ? { profile: local.profile } : {}),
    },
  };
};

const list = (v: unknown): any[] => (Array.isArray(v) ? v.filter(r => r && typeof r === 'object') : []);

export const readBackup = (text: string): Backup => {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError('این فایل پشتیبان برنامه نیست (JSON خوانده نشد).');
  }
  if (!parsed || parsed.app !== 'lingua-cards' || typeof parsed.data !== 'object') throw new BackupError('این فایل پشتیبان Lingua Cards نیست.');
  if (Number(parsed.format) > BACKUP_FORMAT) throw new BackupError('این پشتیبان را نسخهٔ تازه‌تری از برنامه ساخته؛ اول برنامه را به‌روز کن.');
  const d = parsed.data;
  const rows = (v: unknown) => list(v).filter(r => typeof r.id === 'string' && r.id);
  return {
    app: 'lingua-cards',
    format: Number(parsed.format) || BACKUP_FORMAT,
    version: String(parsed.version || ''),
    exportedAt: String(parsed.exportedAt || ''),
    data: {
      decks: rows(d.decks), cards: rows(d.cards), sources: rows(d.sources), chapters: rows(d.chapters),
      occurrences: rows(d.occurrences), knownWords: rows(d.knownWords), speechAttempts: rows(d.speechAttempts), notes: rows(d.notes), practice: rows(d.practice),
      themeExercises: rows(d.themeExercises),
      studyLessons: rows(d.studyLessons),
      podcastEpisodes: rows(d.podcastEpisodes),
      studyHistory: list(d.studyHistory).filter(l => typeof l.cardId === 'string' && typeof l.date === 'string'),
      chapterTexts: rows(d.chapterTexts).filter(t => Array.isArray(t.chunks)),
      ...(d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings) ? { settings: d.settings } : {}),
      ...(d.profile && typeof d.profile === 'object' && !Array.isArray(d.profile) ? { profile: d.profile } : {}),
    },
  };
};

export interface RestorePlan {
  rows: Record<SyncTable, Row[]>;
  studyHistory: StudyLog[];
  chapterTexts: ChapterText[];
  settings?: Partial<Settings>; // the settings this device has no value for
  profile?: Partial<UserProfile>; // the profile's fields left empty here
  counts: Record<SyncTable, number> & { studyHistory: number; settings: number };
}

// Settings and profile fields of the file that this device has no value
// for; keys never come from a file (none are written to it).
const SECRET = new Set(['customApiKey', 'aiKeys', 'dictKeys', 'keysChanged', 'updatedAt', 'fieldsAt', '_rev', 'id', 'profileLastUpdated']);
const missingFields = <T extends Record<string, any>>(file: T | null | undefined, here: Record<string, any> | null | undefined): Partial<T> | undefined => {
  if (!file) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(file)) {
    if (SECRET.has(key) || value === undefined || value === null || value === '') continue;
    const mine = here?.[key];
    if (mine === undefined || mine === null || mine === '') out[key] = value;
  }
  return Object.keys(out).length ? (out as Partial<T>) : undefined;
};

// Whether this device lacks the chapter's latest text (never downloaded, or
// edited more recently on another device).
export const chapterNeedsRemoteText = (
  chapter: { isDeleted?: boolean; textEditedAt?: string },
  localText: { editedAt?: string } | undefined,
): boolean => {
  if (chapter.isDeleted) return false;
  if (!localText) return true;
  return !!chapter.textEditedAt && (localText.editedAt || '') < chapter.textEditedAt;
};

// What putting `backup` back adds to `local`. `newId` makes ids for rows that
// come back; `now` stamps them so the next sync sends them.
export const planRestore = (backup: Backup, local: BackupData, newId: () => string, now: Date = new Date()): RestorePlan => {
  const stamp = now.toISOString();
  const remap: Record<SyncTable, Map<string, string>> = Object.fromEntries(SYNC_TABLES.map(t => [t, new Map()])) as any;
  const taken: Record<SyncTable, Row[]> = Object.fromEntries(SYNC_TABLES.map(t => [t, []])) as any;

  // Which rows come back, and under which id.
  for (const table of SYNC_TABLES) {
    const here = new Map(((local[table] || []) as Row[]).map(r => [r.id, r]));
    for (const row of (backup.data[table] || []) as Row[]) {
      if (row.isDeleted) continue;
      const mine = here.get(row.id);
      if (mine && !mine.isDeleted) continue;
      const id = mine ? newId() : row.id;
      if (id !== row.id) remap[table].set(row.id, id);
      taken[table].push({ ...row, id });
    }
  }
  const to = (table: SyncTable, id: string | undefined) => (id ? remap[table].get(id) || id : id);

  // A row that is here and stays, but points to a row that came back under a
  // new id (the place a deleted card was met in a book), is pointed to the
  // new id; it would point to the deleted row otherwise. Also, a live chapter
  // whose text was edited more recently in the backup takes the newer edit
  // timestamp and word count while keeping its local reading progress.
  const moved = (r: Row) => [['deckId', 'decks'], ['cardId', 'cards'], ['sourceId', 'sources'], ['chapterId', 'chapters']]
    .some(([field, table]) => typeof r[field] === 'string' && remap[table as SyncTable].has(r[field]));
  for (const table of SYNC_TABLES) {
    const inFile = new Map(((backup.data[table] || []) as Row[]).map(r => [r.id, r]));
    for (const mine of (local[table] || []) as Row[]) {
      if (mine.isDeleted || !inFile.has(mine.id) || taken[table].some(r => r.id === mine.id)) continue;
      const fileRow = inFile.get(mine.id)!;
      const newerChapterEdit = table === 'chapters' && typeof fileRow.textEditedAt === 'string' && (mine.textEditedAt || '') < fileRow.textEditedAt;
      if (moved(mine) || newerChapterEdit) {
        taken[table].push({
          ...mine,
          ...(newerChapterEdit ? { textEditedAt: fileRow.textEditedAt, wordCount: fileRow.wordCount } : {}),
        });
      }
    }
  }

  // References follow the rows that moved.
  const rows = {} as Record<SyncTable, Row[]>;
  for (const table of SYNC_TABLES) {
    rows[table] = taken[table].map(r => {
      const out: Row = { ...r, updatedAt: stamp };
      if ('deckId' in r) out.deckId = to('decks', r.deckId);
      if ('cardId' in r && r.cardId) out.cardId = to('cards', r.cardId);
      if ('sourceId' in r) out.sourceId = to('sources', r.sourceId);
      if ('chapterId' in r) out.chapterId = to('chapters', r.chapterId);
      if (table === 'sources' && r.position?.chapterId) out.position = { ...r.position, chapterId: to('chapters', r.position.chapterId) };
      if (table === 'sources' && r.audioPosition?.chapterId) out.audioPosition = { ...r.audioPosition, chapterId: to('chapters', r.audioPosition.chapterId) };
      if (table === 'themeExercises' && Array.isArray(r.cardIds)) out.cardIds = r.cardIds.map((id: string) => to('cards', id) || id);
      if (table === 'podcastEpisodes') {
        if (Array.isArray(r.words)) out.words = r.words.map((w: any) => ({ ...w, cardId: to('cards', w.cardId) || w.cardId }));
        if (Array.isArray(r.segments)) out.segments = r.segments.map((s: any) => (s?.kind === 'word' ? { ...s, cardId: to('cards', s.cardId) || s.cardId } : s));
      }
      if (table === 'studyLessons') {
        if (Array.isArray(r.cardIds)) out.cardIds = r.cardIds.map((id: string) => to('cards', id) || id);
        if (Array.isArray(r.hardCardIds)) out.hardCardIds = r.hardCardIds.map((id: string) => to('cards', id) || id);
        if (Array.isArray(r.words)) out.words = r.words.map((w: any) => ({ ...w, cardId: to('cards', w.cardId) || w.cardId }));
        if (Array.isArray(r.stages)) out.stages = r.stages.map((s: any) => ({
          ...s,
          ...(Array.isArray(s.cardIds) ? { cardIds: s.cardIds.map((id: string) => to('cards', id) || id) } : {}),
        }));
      }
      return out;
    });
  }

  const haveLogs = new Set(local.studyHistory.map(studyLogKey));
  const studyHistory: StudyLog[] = [];
  for (const log of backup.data.studyHistory) {
    const cardId = to('cards', log.cardId)!;
    const moved = cardId !== log.cardId;
    const next: StudyLog = { ...log, cardId, ...(moved ? { uid: newId() } : {}) };
    delete next.id;
    if (!moved && haveLogs.has(studyLogKey(log))) continue;
    studyHistory.push(next);
  }

  const localTexts = new Map(local.chapterTexts.map(t => [t.id, t]));
  const chapterTexts: ChapterText[] = [];
  for (const text of backup.data.chapterTexts) {
    const id = to('chapters', text.id)!;
    const existing = id === text.id ? localTexts.get(id) : undefined;
    const newerEdit = !!text.editedAt && (existing?.editedAt || '') < text.editedAt;
    if (existing && !newerEdit) continue;
    chapterTexts.push({ ...text, id, sourceId: to('sources', text.sourceId)!, uploaded: false });
  }

  // Settings saved on this device count as its own, all of them: a device
  // that never changed one has none saved and takes the file's.
  const settings = missingFields(backup.data.settings, local.settings);
  const profile = missingFields(backup.data.profile || undefined, local.profile || undefined);

  const counts = Object.fromEntries(SYNC_TABLES.map(t => [t, rows[t].length])) as RestorePlan['counts'];
  counts.studyHistory = studyHistory.length;
  counts.settings = (settings ? 1 : 0) + (profile ? 1 : 0);
  return { rows, studyHistory, chapterTexts, counts, ...(settings ? { settings } : {}), ...(profile ? { profile } : {}) };
};

// --- A quiet reminder ---
//
// The account lives in the browser and on the server (on Vercel: an Upstash
// Redis database on its free plan, which nobody backs up for you). A backup
// file once a month is the copy that survives both. This device remembers
// when the last one was made.

const LAST_BACKUP_KEY = 'lc_last_backup';
export const BACKUP_EVERY_DAYS = 30;
const WORTH_BACKING_UP = 20; // cards

export const markBackupMade = (now: Date = new Date()): void => {
  try { localStorage.setItem(LAST_BACKUP_KEY, now.toISOString()); } catch { /* private mode */ }
};

// Whole days since the last backup made on this device; null when none was.
export const daysSinceBackup = (now: Date = new Date()): number | null => {
  try {
    const at = Date.parse(localStorage.getItem(LAST_BACKUP_KEY) || '');
    return Number.isFinite(at) ? Math.max(0, Math.floor((now.getTime() - at) / 86_400_000)) : null;
  } catch {
    return null;
  }
};

export const backupDue = (days: number | null, cardCount: number): boolean =>
  cardCount >= WORTH_BACKING_UP && (days === null || days >= BACKUP_EVERY_DAYS);
