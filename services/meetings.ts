// File: /services/meetings.ts
// Every meeting of a carded word in the books: once per section read, and
// whether its meaning was needed there. Only the first place of a word in
// each book was kept, so a word met ten more times, and understood each
// time, left no trace.
//
// A meeting says how the text went, not that the word is remembered: passing
// over a word does not prove it is known. It is shown and counted, and never
// rates the card.
//
// The meetings of one book are kept on the word's row for it (Occurrence),
// one short entry per section ("3.12": 1), not as rows of their own: the
// account is read and written whole.

import type { Flashcard, Meeting, Occurrence } from '../types';

export const AIDED: Meeting = 0; // its meaning was seen: tapped, written above it, or in a translation
export const UNAIDED: Meeting = 1; // read past without looking
export const HEARD: Meeting = 2; // the section was listened to (driving mode)

type Rows = Pick<Occurrence, 'cardId' | 'sourceId' | 'met' | 'isDeleted'>;

export const meetingKey = (chapterOrder: number, chunk: number): string => `${chapterOrder}.${chunk}`;

// Two answers for one section: a look at the meaning anywhere counts, and
// reading it says more than having heard it. So the lowest stays, whichever
// order they come in.
const lower = (a: Meeting | undefined, b: Meeting): Meeting => (a === undefined || b < a ? b : a);

export const mergeMet = (a?: Record<string, Meeting>, b?: Record<string, Meeting>): Record<string, Meeting> | undefined => {
  if (!a || !b) return a || b;
  const out = { ...a };
  for (const [key, how] of Object.entries(b)) out[key] = lower(out[key], how);
  return out;
};

export const newerRecent = (a?: Occurrence['recent'], b?: Occurrence['recent']): Occurrence['recent'] =>
  !a || !b ? a || b : b.at > a.at ? b : a;

// A sentence longer than this is no example to review with.
const MAX_SENTENCE = 300;

export interface MetCard { card: Pick<Flashcard, 'id'>; sentence: string }

// The book's rows that change when a section with these cards was read. A
// card's meetings go on its row for this chapter, else on its first row in
// the book; a card new to the book gets a row (`create`).
export const noteMeetings = (
  rows: Occurrence[],
  found: MetCard[],
  chapter: { id: string; order: number },
  chunk: number,
  how: (cardId: string) => Meeting,
  create: (met: MetCard) => Occurrence,
  now: Date = new Date(),
): Occurrence[] => {
  const key = meetingKey(chapter.order, chunk);
  const at = now.toISOString();
  const out: Occurrence[] = [];
  for (const met of found) {
    const mine = rows.filter(o => !o.isDeleted && o.cardId === met.card.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const row = mine.find(o => o.chapterId === chapter.id) || mine[0];
    // Where the card was made its meaning was just looked up.
    const madeHere = mine.some(o => o.chapterId === chapter.id && o.chunk === chunk && o.met?.[key] === undefined);
    const value = madeHere ? AIDED : how(met.card.id);
    if (!row) { out.push({ ...create(met), met: { [key]: value } }); continue; }
    const before = row.met?.[key];
    const after = lower(before, value);
    if (before === after) continue;
    const sentence = met.sentence.trim();
    const fresh = before === undefined && sentence && sentence.length <= MAX_SENTENCE && !mine.some(o => o.sentence?.trim() === sentence);
    out.push({
      ...row,
      met: { ...row.met, [key]: after },
      ...(fresh ? { recent: { sentence, at } } : {}),
      updatedAt: at,
    });
  }
  return out;
};

export interface Meetings { total: number; read: number; unaided: number }

const NONE: Meetings = { total: 0, read: 0, unaided: 0 };

// Counted over the sections: two rows of one book may both hold a section.
const countOf = (rows: Pick<Rows, 'sourceId' | 'met'>[]): Meetings => {
  const seen = new Map<string, Meeting>();
  for (const row of rows) {
    for (const [key, how] of Object.entries(row.met || {})) {
      const id = `${row.sourceId}|${key}`;
      seen.set(id, lower(seen.get(id), how));
    }
  }
  if (seen.size === 0) return NONE;
  let read = 0;
  let unaided = 0;
  for (const how of seen.values()) {
    if (how !== HEARD) read++;
    if (how === UNAIDED) unaided++;
  }
  return { total: seen.size, read, unaided };
};

// One card's meetings, from its places.
export const meetingsOf = (places: Pick<Rows, 'sourceId' | 'met'>[]): Meetings => countOf(places);

// Read without looking this often, a word is at home in the books.
export const AT_HOME = 3;

export interface MeetingSummary extends Meetings { atHome: number }

// All cards' meetings, for «پیشرفت». A deleted card's do not count.
export const meetingSummary = (occurrences: Rows[], liveCardIds: Set<string>): MeetingSummary => {
  const byCard = new Map<string, Rows[]>();
  for (const o of occurrences) {
    if (o.isDeleted || !o.met || !liveCardIds.has(o.cardId)) continue;
    const list = byCard.get(o.cardId);
    if (list) list.push(o); else byCard.set(o.cardId, [o]);
  }
  const sum: MeetingSummary = { total: 0, read: 0, unaided: 0, atHome: 0 };
  for (const rows of byCard.values()) {
    const m = countOf(rows);
    sum.total += m.total;
    sum.read += m.read;
    sum.unaided += m.unaided;
    if (m.unaided >= AT_HOME) sum.atHome++;
  }
  return sum;
};
