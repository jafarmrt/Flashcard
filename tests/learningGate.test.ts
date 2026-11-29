import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerCard, bringBack, calculateSrs, isDue, previewIntervals } from '../services/srsService';
import { heardAnswers, heardOn, mistakeSummary, newPracticeAnswer } from '../services/practiceLog';
import { pickPodcastWords } from '../services/podcast';
import type { Flashcard } from '../types';

const NOW = new Date('2026-11-29T10:00:00');
const DAY = 86_400_000;
const learned = (id: string, dueInDays: number, extra: Partial<Flashcard> = {}): Flashcard => ({
  id, deckId: 'd', front: id, back: `meaning ${id}`, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z',
  repetition: 3, easinessFactor: 2.5, interval: 60, stability: 60, difficulty: 5, lapses: 0,
  lastReviewed: new Date(NOW.getTime() - (60 - dueInDays) * DAY).toISOString(),
  dueDate: new Date(NOW.getTime() + dueInDays * DAY).toISOString(), ...extra,
});
const fresh = (id: string): Flashcard => ({
  id, deckId: 'd', front: id, back: `meaning ${id}`, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  repetition: 0, easinessFactor: 2.5, interval: 0, dueDate: NOW.toISOString(),
});

test('a card not due yet keeps its schedule for every answer but "Again"; the buttons say how many days are left', () => {
  const card = learned('a', 20);
  for (const r of ['HARD', 'GOOD', 'EASY'] as const) assert.equal(answerCard(card, r, NOW), card, `${r} leaves it`);
  assert.notEqual(answerCard(card, 'AGAIN', NOW), card);
  const days = previewIntervals(card, NOW);
  assert.equal(days.GOOD, 20);
  assert.equal(days.HARD, 20, '"Hard" no longer pushes it further away');
  // A due card is rated as before.
  const due = learned('b', 0);
  assert.deepEqual(answerCard(due, 'HARD', NOW), calculateSrs(due, 'HARD', NOW));
});

test('a slip outside a review brings a learned card back tomorrow with its memory as it was, and repeats change nothing', () => {
  const card = learned('a', 40);
  const back = bringBack(card, NOW);
  const tomorrow = new Date(NOW); tomorrow.setHours(0, 0, 0, 0); tomorrow.setDate(tomorrow.getDate() + 1);
  assert.equal(back.dueDate, tomorrow.toISOString());
  assert.equal(back.stability, 60);
  assert.equal(back.difficulty, 5);
  assert.equal(back.lapses, 0, 'no lapse for one wrong click');
  assert.equal(back.repetition, 3);
  assert.equal(bringBack(back, NOW), back, 'a second slip the same day changes nothing');
  assert.equal(bringBack(fresh('n'), NOW).dueDate, NOW.toISOString(), 'a new card is already waiting');
  const dueToday = learned('t', 0);
  assert.equal(bringBack(dueToday, NOW), dueToday);
  // A card from before FSRS keeps when it was last reviewed.
  const old = { ...learned('o', 30), stability: undefined, difficulty: undefined, lastReviewed: undefined } as Flashcard;
  assert.equal(bringBack(old, NOW).lastReviewed, new Date(Date.parse(old.dueDate) - old.interval * DAY).toISOString());
});

test('the user\'s own day decides what is due on a server in UTC', () => {
  const card = learned('a', 0, { dueDate: '2026-11-29T20:30:00Z' }); // midnight in Tehran
  const morning = new Date('2026-11-29T05:00:00Z');
  assert.equal(isDue(card, morning, 210), false, 'tomorrow in Tehran');
  assert.equal(isDue(card, morning, 0), true, 'today in UTC');
});

test('words heard in the car are kept once a day, stay out of the mistakes, and the next podcast picks others', () => {
  const cards = Array.from({ length: 14 }, (_, i) => learned(`w${i}`, -1, { lapses: 14 - i }));
  const practice = heardAnswers(['w0', 'w1', 'w0'], [], NOW);
  assert.equal(practice.length, 2);
  assert.equal(heardAnswers(['w0', 'w2'], practice, NOW).length, 1, 'w0 was already heard today');
  assert.deepEqual([...heardOn(practice, '2026-11-29')].sort(), ['w0', 'w1']);
  const wrong = newPracticeAnswer({ cardId: 'w5', kind: 'quiz', right: false }, NOW);
  assert.deepEqual(mistakeSummary([...practice, wrong], cards, '2026-11-29').words.map(w => w.card.id), ['w5'], 'hearing is not a mistake');

  const picked = pickPodcastWords(cards, practice, 15, NOW).map(c => c.id);
  assert.equal(picked.length, 10);
  assert.ok(!picked.includes('w0') && !picked.includes('w1'), 'the heard words wait while others remain');
  const all = pickPodcastWords(cards.slice(0, 11), practice, 15, NOW).map(c => c.id);
  assert.equal(all.length, 10, 'when too few remain, heard ones fill the episode');
});
