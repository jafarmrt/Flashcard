// The month's practice beside the reading, for «پیشرفت»: lessons and their
// minutes, how often the first answer in quizzes and listening was right,
// and where the reviews were done. The page counted reading and reviews
// only, so an hour's lesson every day did not show.

import type { PracticeAnswer, SavedStudyLesson, StudyLog } from '../types';

export interface PracticeMonth {
  lessons: number;
  lessonMinutes: number;
  answers: number; // first answers of quizzes and listening
  right: number;
  percent: number | null;
  reviews: { review: number; lesson: number; telegram: number };
}

const dayBefore = (today: string, n: number): string =>
  new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export const practiceMonth = (
  lessons: SavedStudyLesson[], practice: PracticeAnswer[], logs: StudyLog[], today: string, days = 30,
): PracticeMonth => {
  const from = dayBefore(today, days - 1);
  const inWindow = (day: string) => day >= from && day <= today;
  const done = lessons.filter(l => !l.isDeleted && inWindow(l.day));
  const answers = practice.filter(a => !a.isDeleted && a.kind !== 'heard' && inWindow(a.day));
  const right = answers.filter(a => a.right).length;
  const reviews = { review: 0, lesson: 0, telegram: 0 };
  // Reviews logged before 7.30.0 have no source: they count as reviews.
  for (const log of logs) if (inWindow(log.date)) reviews[log.source || 'review']++;
  return {
    lessons: done.length,
    lessonMinutes: Math.round(done.reduce((n, l) => n + (l.elapsedSeconds || 0), 0) / 60),
    answers: answers.length,
    right,
    percent: answers.length ? Math.round((right / answers.length) * 100) : null,
    reviews,
  };
};
