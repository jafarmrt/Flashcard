import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reschedule, withNewerSchedule } from '../services/cardSchedule';
import { answerCard, bringBack } from '../services/srsService';
import { mergeRow } from '../services/rowMerge';
import { applyChanges, upgradeStore } from '../server/syncStore';
import type { Flashcard, PerformanceRating } from '../types';

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-20T08:00:00Z');
const at = (hours: number) => new Date(T0 + hours * 3_600_000);

// A learned card, due today, last changed long ago.
const old: Flashcard = {
  id: 'a', deckId: 'd', front: 'harbor', back: 'بندر', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-30T08:00:00Z',
  repetition: 3, easinessFactor: 2.5, interval: 20, stability: 20, difficulty: 5, lapses: 0,
  lastReviewed: '2026-11-30T08:00:00Z', dueDate: '2026-12-20T00:00:00Z',
};
const review = (card: Flashcard, hours: number, rating: PerformanceRating = 'GOOD') => reschedule(card, answerCard(card, rating, at(hours)), at(hours).toISOString());
const edit = (card: Flashcard, hours: number, back: string): Flashcard => ({ ...card, back, updatedAt: at(hours).toISOString() });
const slip = (card: Flashcard, hours: number) => reschedule(card, bringBack(card, at(hours)), at(hours).toISOString(), false);

// The same result whichever copy reached the server first.
const merge = (x: Flashcard, y: Flashcard): Flashcard => {
  const one = mergeRow('cards', x as any, y as any);
  assert.deepEqual(mergeRow('cards', y as any, x as any), one, 'the order does not matter');
  assert.deepEqual(mergeRow('cards', one, x as any), one, 'merging again changes nothing');
  assert.deepEqual(mergeRow('cards', one, y as any), one);
  return one as unknown as Flashcard;
};

test('an edit made on an old copy after a review keeps the review', () => {
  const reviewed = review(old, 0);
  const merged = merge(reviewed, edit(old, 1, 'لنگرگاه'));
  assert.equal(merged.back, 'لنگرگاه');
  assert.equal(merged.stability, reviewed.stability);
  assert.equal(merged.dueDate, reviewed.dueDate);
  assert.equal(merged.updatedAt, at(1).toISOString());
});

test('a review made on an old copy after an edit keeps the edit', () => {
  const reviewed = review(old, 1);
  const merged = merge(edit(old, 0, 'لنگرگاه'), reviewed);
  assert.equal(merged.back, 'لنگرگاه');
  assert.equal(merged.dueDate, reviewed.dueDate);
  // And a third copy with an edit from before that one does not come back.
  assert.equal(merge(merged, edit(old, -1, 'اسکله')).back, 'لنگرگاه');
});

test('of two reviews the later counts, of two edits the later', () => {
  const again = review(old, 2, 'AGAIN');
  assert.equal(merge(review(old, 0), again).dueDate, again.dueDate);
  assert.equal(merge(edit(review(old, 0), 1, 'یک'), edit(old, 2, 'دو')).back, 'دو');
});

test('a slip on an old copy brings the card back sooner and keeps the review\'s memory', () => {
  const notDue = { ...old, dueDate: new Date(T0 + 10 * DAY).toISOString() };
  const early = review(old, 0, 'EASY');
  const merged = merge(early, slip(notDue, 1));
  assert.equal(merged.stability, early.stability);
  assert.ok(Date.parse(merged.dueDate) <= T0 + 2 * DAY, 'due tomorrow');
  // Forgotten in the review: that comes back today, the slip does not put it off.
  const again = review(old, 0, 'AGAIN');
  assert.equal(merge(again, slip(notDue, 1)).dueDate, again.dueDate);
});

test('an undone review stays undone', () => {
  const reviewed = review(old, 0);
  const undone = reschedule(reviewed, old, at(1).toISOString());
  const merged = merge(reviewed, undone);
  assert.equal(merged.stability, old.stability);
  assert.equal(merged.dueDate, old.dueDate);
});

test('cards from before these times merge by their last review', () => {
  const { contentAt: _c, ratedAt: _r, scheduledAt: _s, ...before } = review(old, 0);
  const merged = merge(before as Flashcard, edit(old, 1, 'لنگرگاه'));
  assert.equal(merged.back, 'لنگرگاه');
  assert.equal(merged.dueDate, before.dueDate);
});

test('a deletion still wins over a review', () => {
  assert.equal(merge(review(old, 1), { ...old, isDeleted: true, updatedAt: at(0).toISOString() }).isDeleted, true);
});

test('a session\'s copy takes a newer schedule from the database, and only that', () => {
  const stored = { ...review(old, 1), back: 'x' };
  const copy = withNewerSchedule(old, stored);
  assert.equal(copy.dueDate, stored.dueDate);
  assert.equal(copy.back, old.back);
  assert.equal(withNewerSchedule(stored, old), stored);
});

test('the server keeps both and sends the merged card back to the device that edited', () => {
  const now = at(3).getTime();
  const { store } = upgradeStore(null, () => 's');
  applyChanges(store, { cards: [review(old, 0)] } as any, now);
  const echo = applyChanges(store, { cards: [edit(old, 1, 'لنگرگاه')] } as any, now);
  assert.equal(store.cards[0].back, 'لنگرگاه');
  assert.ok(store.cards[0].stability > 20);
  assert.equal(echo.rows.has('cards:a'), false);
});
