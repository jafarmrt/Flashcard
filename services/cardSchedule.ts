// File: /services/cardSchedule.ts
// A card is two things in one row: what it says (its content) and when it
// comes back (its schedule). `updatedAt` is one time for both, so when two
// devices changed a card before they synced, the newer row won whole: a
// corrected meaning made on an old copy threw away the review done since,
// and a review on an old copy threw away the correction. Each part has its
// own time here and is merged on its own (services/rowMerge).
//
// Only a change of the schedule sets these times (`reschedule`); every
// other save of a card just moves `updatedAt`, as before.

import type { Flashcard } from '../types';

// What the learner remembers: set by a rating and by undoing one.
const MEMORY_FIELDS = ['repetition', 'easinessFactor', 'stability', 'difficulty', 'lastReviewed', 'lapses'] as const;
// When the card comes back: set by the same, and by a slip (bringBack).
const DUE_FIELDS = ['interval', 'dueDate'] as const;
export const SCHEDULE_FIELDS = [...MEMORY_FIELDS, ...DUE_FIELDS] as const;

type CardLike = Partial<Flashcard>;

const time = (iso?: string) => new Date(iso || 0).getTime() || 0;

const take = <T extends CardLike>(card: T, from: CardLike, fields: readonly (keyof Flashcard)[]): T => {
  const next: any = { ...card };
  for (const field of fields) {
    if (from[field] === undefined) delete next[field];
    else next[field] = from[field];
  }
  return next;
};

// The content's last change. When the row's last change was its schedule,
// `contentAt` remembers the time before it.
const contentIso = (card: CardLike): string | undefined =>
  (card.scheduledAt && card.scheduledAt === card.updatedAt ? card.contentAt || card.createdAt : card.updatedAt);
// A card last rated before these times existed counts from its last review.
const memoryTime = (card: CardLike) => Math.max(time(card.ratedAt), time(card.lastReviewed));
const dueTime = (card: CardLike) => Math.max(time(card.scheduledAt), memoryTime(card));

// `stored` with the schedule of `next`, as changed at `at`. `rated`: by a
// rating or its undo, not only moved nearer after a slip.
export const reschedule = (stored: Flashcard, next: Flashcard, at: string, rated = true): Flashcard => {
  const contentAt = contentIso(stored);
  return {
    ...take(stored, next, SCHEDULE_FIELDS),
    ...(contentAt ? { contentAt } : {}),
    ...(rated ? { ratedAt: at } : {}),
    scheduledAt: at,
    updatedAt: at,
  };
};

// A review session's copy of a card with the schedule the database holds,
// when that one is newer: a sync during the session brought a review made
// elsewhere, and rating the old copy would have counted from before it.
export const withNewerSchedule = (copy: Flashcard, stored: Flashcard): Flashcard =>
  (dueTime(stored) > dueTime(copy)
    ? take(copy, stored, [...SCHEDULE_FIELDS, 'ratedAt', 'scheduledAt'])
    : copy);

// Two versions of one card: the newer content with the newer schedule.
// `winner` is the version with the newer `updatedAt`; it also decides where
// the times are equal, and is returned as it is when it wins every part.
export const mergeCards = <T extends CardLike>(cloud: T, client: T, winner: T): T => {
  const newer = (of: (card: CardLike) => number): T => {
    const a = of(client);
    const b = of(cloud);
    return a === b ? winner : a > b ? client : cloud;
  };
  const content = newer(card => time(contentIso(card)));
  const memory = newer(memoryTime);
  const due = newer(dueTime);
  if (content === winner && memory === winner && due === winner) return winner;
  let merged = take(content, memory, [...MEMORY_FIELDS, 'ratedAt']);
  // A slip noted on one copy after the review on the other: the review's
  // memory stays and the card comes back at the nearer of the two dates.
  const dates = due !== memory && time(memory.dueDate) < time(due.dueDate) ? memory : due;
  merged = take(merged, dates, DUE_FIELDS);
  const contentAt = contentIso(content);
  return {
    ...take(merged, due, ['scheduledAt']),
    ...(contentAt ? { contentAt } : {}),
    updatedAt: winner.updatedAt,
  };
};
