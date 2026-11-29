// A deleted row stays in the account for good (a deletion must reach every
// device and stay there), so it keeps what tells a device which row is gone
// and nothing of what it held: a deleted note kept its text, a deleted
// lesson every word with its meaning. (Podcast episodes: podcastStore
// removedEpisode.)

import type { SavedStudyLesson, SavedThemeExercise, TextNote } from '../types';

export const removedNote = (note: TextNote, nowIso: string): TextNote => {
  const { by: _by, ...rest } = note;
  return { ...rest, quote: '', text: '', isDeleted: true, updatedAt: nowIso };
};

export const removedThemeExercise = (exercise: SavedThemeExercise, nowIso: string): SavedThemeExercise => {
  const { story: _s, contrastUnits: _c, ...rest } = exercise;
  return { ...rest, titleFa: '', cardIds: [], targetWords: [], isDeleted: true, updatedAt: nowIso };
};

export const removedLesson = (lesson: SavedStudyLesson, nowIso: string): SavedStudyLesson => {
  const { ratings: _r, ...rest } = lesson;
  return { ...rest, titleFa: '', cardIds: [], words: [], stages: [], hardCardIds: [], isDeleted: true, updatedAt: nowIso };
};
