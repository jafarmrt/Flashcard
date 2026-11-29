// A deleted row stays in the account for good (a deletion must reach every
// device and stay there), so it keeps what tells a device which row is gone
// and nothing of what it held: a deleted note kept its text, a deleted
// lesson every word with its meaning, a deleted card its meaning,
// examples, collocations and notes (on 2026-11-29, 180 deleted cards were
// about a quarter of the account's record).

import type { Flashcard, PodcastEpisode, SavedStudyLesson, SavedThemeExercise, TextNote } from '../types';
import { removedEpisode } from './podcastStore.js';

// The fields a card must have, empty; its schedule is of no use any more.
export const removedCard = (card: Flashcard, nowIso: string): Flashcard => ({
  id: card.id,
  deckId: card.deckId,
  front: '',
  back: '',
  repetition: 0,
  easinessFactor: 2.5,
  interval: 0,
  dueDate: card.dueDate,
  createdAt: card.createdAt,
  updatedAt: nowIso,
  isDeleted: true,
});

export const removedNote = (note: TextNote, nowIso: string): TextNote => {
  const { by: _by, ...rest } = note;
  return { ...rest, quote: '', text: '', isDeleted: true, updatedAt: nowIso };
};

export const removedThemeExercise = (exercise: SavedThemeExercise, nowIso: string): SavedThemeExercise => {
  const { story: _s, contrastUnits: _c, ...rest } = exercise;
  return { ...rest, titleFa: '', cardIds: [], targetWords: [], isDeleted: true, updatedAt: nowIso };
};

export const removedLesson = (lesson: SavedStudyLesson, nowIso: string): SavedStudyLesson => {
  const { ratings: _r, passage: _p, sourceLabelFa: _src, storyRight: _sr, storyTotal: _st, ...rest } = lesson;
  return { ...rest, titleFa: '', cardIds: [], words: [], stages: [], hardCardIds: [], isDeleted: true, updatedAt: nowIso };
};

// Any synced row as a deleted row keeps it, by table; tables not listed keep
// their rows as they are (decks, sources and the like hold little). The
// server applies it to every deleted row it stores, so rows deleted before
// this, or sent by an older app, are emptied too. The row keeps its time.
const EMPTIED: Record<string, (row: any, at: string) => any> = {
  cards: (r: Flashcard, at) => removedCard(r, at),
  notes: (r: TextNote, at) => removedNote(r, at),
  themeExercises: (r: SavedThemeExercise, at) => removedThemeExercise(r, at),
  studyLessons: (r: SavedStudyLesson, at) => removedLesson(r, at),
  podcastEpisodes: (r: PodcastEpisode, at) => removedEpisode(r, at),
};

export const emptiedRow = <T extends { isDeleted?: boolean; updatedAt?: string }>(table: string, row: T): T => {
  const empty = EMPTIED[table];
  if (!empty || !row.isDeleted) return row;
  const out = empty(row, row.updatedAt || '');
  if (!row.updatedAt) delete out.updatedAt;
  return out;
};
