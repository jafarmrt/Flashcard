import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerCard, bringBack, calculateSrs, isDue, previewIntervals } from '../services/srsService';
import { heardOn, mistakeSummary, newPracticeAnswer } from '../services/practiceLog';
import { withHeard } from '../services/heardToday';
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
  // Rows of kind "heard" written by 7.30.0 still count.
  const practice = [newPracticeAnswer({ cardId: 'w0', kind: 'heard', right: true }, NOW)];
  assert.deepEqual([...heardOn(practice, '2026-11-29')], ['w0']);
  const today = withHeard(withHeard({ day: '2026-11-28', ids: ['old'] }, ['w1', 'w0'], '2026-11-29'), ['w1'], '2026-11-29');
  assert.deepEqual(today, { day: '2026-11-29', ids: ['w1', 'w0'] }, 'once each, today only');
  const heardHere = new Set(today.ids);
  const wrong = newPracticeAnswer({ cardId: 'w5', kind: 'quiz', right: false }, NOW);
  assert.deepEqual(mistakeSummary([...practice, wrong], cards, '2026-11-29').words.map(w => w.card.id), ['w5'], 'hearing is not a mistake');

  const picked = pickPodcastWords(cards, practice, 15, NOW, heardHere).map(c => c.id);
  assert.equal(picked.length, 10);
  assert.ok(!picked.includes('w0') && !picked.includes('w1'), 'the heard words wait while others remain');
  const all = pickPodcastWords(cards.slice(0, 11), practice, 15, NOW, heardHere).map(c => c.id);
  assert.equal(all.length, 10, 'when too few remain, heard ones fill the episode');
});

test('a deleted note, theme exercise or lesson keeps nothing of what it held', async () => {
  const { removedLesson, removedNote, removedThemeExercise } = await import('../services/removedRows');
  const at = '2026-11-29T12:00:00.000Z';
  const note = removedNote({ id: 'n', sourceId: 's', chapterId: 'c', chunk: 0, kind: 'translation', from: 0, to: 3, quote: 'four words here too', text: 'ترجمه', by: 'Gemini', createdAt: at, updatedAt: at }, at);
  assert.deepEqual([note.quote, note.text, note.by, note.isDeleted, note.sourceId], ['', '', undefined, true, 's']);
  const ex = removedThemeExercise({ id: 'e', themeName: 't', kind: 'story', titleFa: 'داستان', cardIds: ['a'], targetWords: ['w'], story: { title: 'x' } as any, createdAt: at, updatedAt: at }, at);
  assert.deepEqual([ex.cardIds, ex.targetWords, ex.story, ex.isDeleted], [[], [], undefined, true]);
  const lesson = removedLesson({ id: 'l', day: '2026-11-29', durationMinutes: 30, titleFa: 'جلسه', status: 'completed', currentStageIndex: 2, cardIds: ['a'], words: [{ cardId: 'a', front: 'w', back: 'م' } as any], stages: [], reviewedCount: 1, quizRight: 1, quizTotal: 1, clozeRight: 0, clozeTotal: 0, hardCardIds: ['a'], ratings: { a: 'GOOD' }, elapsedSeconds: 60, startedAt: at, createdAt: at, updatedAt: at }, at);
  assert.deepEqual([lesson.words, lesson.cardIds, lesson.hardCardIds, lesson.ratings, lesson.isDeleted], [[], [], [], undefined, true]);
});

test('the month\'s practice counts lessons, first answers and where reviews were done', async () => {
  const { practiceMonth } = await import('../services/practiceStats');
  const lesson = (id: string, day: string, seconds: number, extra = {}) => ({ id, day, elapsedSeconds: seconds, ...extra }) as any;
  const answer = (day: string, right: boolean, kind = 'quiz') => ({ id: `${day}-${right}-${kind}`, cardId: 'c', kind, right, day }) as any;
  const m = practiceMonth(
    [lesson('a', '2026-11-29', 1800), lesson('b', '2026-11-10', 2700), lesson('old', '2026-10-01', 3600), lesson('gone', '2026-11-28', 600, { isDeleted: true })],
    [answer('2026-11-29', true), answer('2026-11-29', false), answer('2026-11-20', true, 'listening'), answer('2026-11-29', true, 'heard'), answer('2026-09-01', false)],
    [{ cardId: 'c', date: '2026-11-29', rating: 'GOOD', source: 'telegram' }, { cardId: 'c', date: '2026-11-29', rating: 'GOOD', source: 'lesson' }, { cardId: 'c', date: '2026-11-02', rating: 'AGAIN' }],
    '2026-11-29',
  );
  assert.deepEqual(m, { lessons: 2, lessonMinutes: 75, answers: 3, right: 2, percent: 67, reviews: { review: 1, lesson: 1, telegram: 1 } });
});
