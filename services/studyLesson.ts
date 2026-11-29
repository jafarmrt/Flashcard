// File: /services/studyLesson.ts
// Structured timed study lessons (30, 45, or 60 minutes) built deterministically
// from the learner's own flashcards. Every lesson combines active FSRS review,
// a mixed four-choice quiz, transfer into a novel cohesive passage, and active
// orthographic/audio consolidation, and is saved under that calendar day
// (`studyLessons`) so it can be resumed or replayed across devices.

import type {
  Flashcard,
  LessonDuration,
  LessonStageSpec,
  LessonWordSnapshot,
  Occurrence,
  PerformanceRating,
  PracticeAnswer,
  SavedMicroStory,
  SavedStudyLesson,
} from '../types';
import type { CardPlace } from './library';
import type { AiRequestOptions } from './geminiService';
import { parseJsonFromAiResponse } from './geminiService';
import { aiGenerate } from './aiClient';
import { dayString } from './calendar';
import { clozeFor, type Cloze } from './cloze';
import { mistakeSummary } from './practiceLog';
import { isDue, isNewCard } from './srsService';
import { cardHasTheme, offlineMicroStory, parseMicroStory } from './wordThemes';

export interface LessonBlueprint {
  durationMinutes: LessonDuration;
  titleFa: string;
  taglineFa: string;
  wordCount: number;
  maxNewShare: number;
  quizCount: number;
  storyCount: number;
  clozeCount: number;
  splitReview: boolean;
  stageSummaryFa: string;
}

export const LESSON_BLUEPRINTS: Record<LessonDuration, LessonBlueprint> = {
  30: {
    durationMinutes: 30,
    titleFa: 'آموزش ۳۰ دقیقه‌ای',
    taglineFa: 'نیم ساعت متمرکز: مرور فعال، آزمون چندوجهی، متن تازه و تثبیت املایی',
    wordCount: 15,
    maxNewShare: 6,
    quizCount: 10,
    storyCount: 5,
    clozeCount: 6,
    splitReview: false,
    stageSummaryFa: '۱۵ واژه · مرور فعال + آزمون ۱۰ سؤالی + متن تازه + ۶ تمرین نوشتن فعال',
  },
  45: {
    durationMinutes: 45,
    titleFa: 'آموزش ۴۵ دقیقه‌ای',
    taglineFa: 'چهل‌وپنج دقیقه با عمق بیشتر روی واژه‌های موعددار، متن تازه و تولید فعال',
    wordCount: 22,
    maxNewShare: 8,
    quizCount: 14,
    storyCount: 6,
    clozeCount: 8,
    splitReview: false,
    stageSummaryFa: '۲۲ واژه · مرور فعال + آزمون ۱۴ سؤالی + متن تازه + ۸ تمرین نوشتن فعال',
  },
  60: {
    durationMinutes: 60,
    titleFa: 'آموزش ۶۰ دقیقه‌ای',
    taglineFa: 'یک ساعت کامل در دو نوبت مرور بی‌خستگی، آزمون، متن تازه و تثبیت پایانی',
    wordCount: 30,
    maxNewShare: 10,
    quizCount: 18,
    storyCount: 8,
    clozeCount: 10,
    splitReview: true,
    stageSummaryFa: '۳۰ واژه · دو بخش مرور ۱۵تایی + آزمون ۱۸ سؤالی + متن تازه + ۱۰ تمرین نوشتن فعال',
  },
};

export const LESSON_DURATIONS: readonly LessonDuration[] = [30, 45, 60] as const;

export type LessonWordSource =
  | { kind: 'smart' }
  | { kind: 'theme'; themeName: string }
  | { kind: 'source'; sourceId: string };

const stabilityOf = (c: Flashcard): number =>
  typeof c.stability === 'number' ? c.stability : Math.max(0, c.interval || 0);

// Filters the learner's vocabulary to the chosen lesson scope (smart all-cards,
// a thematic bundle, or a specific book/source).
export const cardsForLessonSource = (
  cards: readonly Flashcard[],
  source: LessonWordSource,
  occurrences: readonly Occurrence[] = [],
): Flashcard[] => {
  const live = cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim());
  if (source.kind === 'smart') return live;
  if (source.kind === 'theme') {
    return source.themeName ? live.filter(c => cardHasTheme(c, source.themeName)) : [];
  }
  if (!source.sourceId) return [];
  const inSource = new Set(
    occurrences.filter(o => !o.isDeleted && o.sourceId === source.sourceId).map(o => o.cardId),
  );
  return live.filter(c => inSource.has(c.id));
};

// Selects up to `targetCount` cards for a timed lesson in priority order:
//   1. Words with unresolved mistakes in quiz/listening (`mistakeSummary`);
//   2. Due review cards (most fragile / highest lapses first);
//   3. Due new cards up to `maxNewShare` (oldest first);
//   4. Weakest learned cards not yet due, then remaining new cards if needed.
export const pickLessonCards = (
  cards: Flashcard[],
  practice: PracticeAnswer[],
  targetCount: number,
  maxNewShare: number,
  now: Date = new Date(),
  newLeft: number = Infinity, // new cards the daily cap still allows today
): Flashcard[] => {
  const live = cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim());
  if (live.length === 0 || targetCount <= 0) return [];

  const picked: Flashcard[] = [];
  const taken = new Set<string>();
  const add = (card: Flashcard | undefined) => {
    if (!card || taken.has(card.id) || picked.length >= targetCount) return;
    taken.add(card.id);
    picked.push(card);
  };

  const byId = new Map(live.map(c => [c.id, c]));
  const mistakes = mistakeSummary(practice, live, dayString(now));
  for (const m of mistakes.words) {
    add(byId.get(m.card.id));
  }

  const dueReviews = live
    .filter(c => !taken.has(c.id) && !isNewCard(c) && isDue(c, now))
    .sort((a, b) => {
      const lapseDiff = (b.lapses || 0) - (a.lapses || 0);
      if (lapseDiff !== 0) return lapseDiff;
      return stabilityOf(a) - stabilityOf(b);
    });
  for (const c of dueReviews) add(c);

  // A lesson starts new cards like a review does: within the day's cap.
  const newCandidates = live
    .filter(c => !taken.has(c.id) && isNewCard(c))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
    .slice(0, Math.max(0, newLeft));
  for (const c of newCandidates.slice(0, maxNewShare)) add(c);

  const learnedRest = live
    .filter(c => !taken.has(c.id) && !isNewCard(c))
    .sort((a, b) => stabilityOf(a) - stabilityOf(b));
  for (const c of learnedRest) add(c);

  for (const c of newCandidates.slice(maxNewShare)) add(c);

  return picked;
};

// Picks the next highest-priority candidate from `pool` when the learner swaps
// a word out in the pre-lesson preview.
export const nextLessonReplacement = (
  pool: Flashcard[],
  practice: PracticeAnswer[],
  currentIds: ReadonlySet<string>,
  skippedIds: ReadonlySet<string>,
  now: Date = new Date(),
  newLeft: number = Infinity,
): Flashcard | undefined => {
  const unseen = pool.filter(c => !currentIds.has(c.id) && !skippedIds.has(c.id));
  if (unseen.length > 0) {
    return pickLessonCards(unseen, practice, 1, 1, now, newLeft)[0];
  }
  const anyOther = pool.filter(c => !currentIds.has(c.id));
  return anyOther.length > 0
    ? pickLessonCards(anyOther, practice, 1, 1, now, newLeft)[0]
    : undefined;
};

const snapshotWord = (
  card: Flashcard,
  places?: Map<string, CardPlace[]>,
): LessonWordSnapshot => {
  const bookSentence = places?.get(card.id)?.find(p => p.sentence?.trim())?.sentence;
  const fallbackSentence =
    card.sourceSentence?.trim() || card.exampleSentenceTarget?.find(s => s.trim());
  return {
    cardId: card.id,
    front: card.front.trim(),
    back: card.back.trim(),
    ...(card.partOfSpeech?.trim() ? { partOfSpeech: card.partOfSpeech.trim() } : {}),
    ...(bookSentence || fallbackSentence
      ? { sentence: (bookSentence || fallbackSentence)!.trim() }
      : {}),
  };
};

export interface CreateLessonInput {
  id?: string;
  durationMinutes: LessonDuration;
  cards: Flashcard[];
  chosenCards?: Flashcard[]; // explicit pre-approved word list from the lesson planner
  sourceLabelFa?: string;
  practice: PracticeAnswer[];
  places?: Map<string, CardPlace[]>;
  today: string;
  now?: Date;
  newLeft?: number; // new cards the daily cap still allows today
}

export const createStudyLesson = ({
  id,
  durationMinutes,
  cards,
  chosenCards,
  sourceLabelFa,
  practice,
  places,
  today,
  now = new Date(),
  newLeft,
}: CreateLessonInput): SavedStudyLesson | null => {
  const blueprint = LESSON_BLUEPRINTS[durationMinutes];
  const chosen = chosenCards
    ? chosenCards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim())
    : pickLessonCards(
        cards,
        practice,
        blueprint.wordCount,
        blueprint.maxNewShare,
        now,
        newLeft,
      );
  if (chosen.length === 0) return null;

  const livePoolCount = cards.filter(
    c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim(),
  ).length;
  const canRunFourChoice = livePoolCount >= 4;

  const stages: LessonStageSpec[] = [];
  const cardIds = chosen.map(c => c.id);

  if (blueprint.splitReview && chosen.length >= 12) {
    const mid = Math.ceil(chosen.length / 2);
    const part1 = cardIds.slice(0, mid);
    const part2 = cardIds.slice(mid);
    stages.push({
      id: 'review-1',
      kind: 'review',
      titleFa: 'بخش اول مرور واژه‌ها',
      subtitleFa: 'یادآوری فعال معنی و جایگاه واژه‌ها در جمله',
      estimatedMinutes: Math.round(durationMinutes * 0.22),
      cardIds: part1,
      targetCount: part1.length,
      completed: false,
    });
    stages.push({
      id: 'review-2',
      kind: 'review',
      titleFa: 'بخش دوم مرور واژه‌ها',
      subtitleFa: 'ادامهٔ مرور با حفظ تمرکز و ثبت زمان‌بندی مرور بعدی',
      estimatedMinutes: Math.round(durationMinutes * 0.22),
      cardIds: part2,
      targetCount: part2.length,
      completed: false,
    });
  } else {
    stages.push({
      id: 'review-1',
      kind: 'review',
      titleFa: 'مرور فعال واژه‌ها',
      subtitleFa: 'بررسی کارت‌های منتخب و به‌روزرسانی زمان مرور هر واژه',
      estimatedMinutes: Math.round(durationMinutes * 0.4),
      cardIds,
      targetCount: cardIds.length,
      completed: false,
    });
  }

  if (canRunFourChoice) {
    const quizCount = Math.min(chosen.length, blueprint.quizCount);
    stages.push({
      id: 'quiz-1',
      kind: 'quiz',
      titleFa: 'آزمون چهارگزینه‌ای جلسه',
      subtitleFa: 'سنجش ترکیبی معنی و تمایز واژه‌های همین جلسه',
      estimatedMinutes: Math.round(durationMinutes * 0.23),
      cardIds,
      targetCount: quizCount,
      completed: false,
    });
  }

  const storyCount = Math.min(chosen.length, blueprint.storyCount);
  if (storyCount >= 2) {
    stages.push({
      id: 'story-1',
      kind: 'story',
      titleFa: 'متن تازهٔ هم‌بافت',
      subtitleFa: 'مواجهه با واژه‌های جلسه در یک متن و موقعیت تازه بیرون از جملهٔ قبلی',
      estimatedMinutes: Math.max(4, Math.round(durationMinutes * 0.19)),
      cardIds,
      targetCount: storyCount,
      completed: false,
    });
  }

  const clozeCount = Math.min(chosen.length, blueprint.clozeCount);
  stages.push({
    id: 'cloze-1',
    kind: 'cloze',
    titleFa: 'تثبیت فعال املایی و شنیداری',
    subtitleFa: 'فراخوانی و نوشتن فعال واژه‌ها با کمک صدا و جمله (با اولویت واژه‌های دشوار)',
    estimatedMinutes: Math.max(
      4,
      durationMinutes - stages.reduce((sum, s) => sum + s.estimatedMinutes, 0),
    ),
    cardIds,
    targetCount: clozeCount,
    completed: false,
  });

  const nowIso = now.toISOString();
  return {
    id: id || crypto.randomUUID(),
    day: today,
    durationMinutes,
    titleFa: blueprint.titleFa,
    ...(sourceLabelFa?.trim() ? { sourceLabelFa: sourceLabelFa.trim() } : {}),
    status: 'in_progress',
    currentStageIndex: 0,
    cardIds,
    words: chosen.map(c => snapshotWord(c, places)),
    stages,
    reviewedCount: 0,
    quizRight: 0,
    quizTotal: 0,
    storyRight: 0,
    storyTotal: 0,
    clozeRight: 0,
    clozeTotal: 0,
    hardCardIds: [],
    elapsedSeconds: 0,
    startedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

export interface StageCompletionInput {
  rightCount: number;
  totalCount: number;
  hardIds?: string[];
  addedSeconds?: number;
}

// The lesson with `cardId`'s rating recorded, or null when the card was
// already rated in it (the caller then leaves its schedule alone).
export const withLessonRating = (
  lesson: SavedStudyLesson,
  cardId: string,
  rating: PerformanceRating,
  nowIso: string = new Date().toISOString(),
): SavedStudyLesson | null =>
  lesson.ratings?.[cardId]
    ? null
    : { ...lesson, ratings: { ...lesson.ratings, [cardId]: rating }, updatedAt: nowIso };

// The lesson without `cardId`'s rating (its review was undone).
export const withoutLessonRating = (
  lesson: SavedStudyLesson,
  cardId: string,
  nowIso: string = new Date().toISOString(),
): SavedStudyLesson => {
  if (!lesson.ratings?.[cardId]) return lesson;
  const { [cardId]: _undone, ...rest } = lesson.ratings;
  return { ...lesson, ratings: rest, updatedAt: nowIso };
};

// Saves the generated novel passage on the lesson so resuming or replaying
// opens the exact same text without another AI call.
export const withLessonPassage = (
  lesson: SavedStudyLesson,
  passage: SavedMicroStory,
  nowIso: string = new Date().toISOString(),
): SavedStudyLesson => ({
  ...lesson,
  passage,
  updatedAt: nowIso,
});

// The cards of a stage still to be rated in this lesson.
export const unratedCardIds = (cardIds: string[], ratings: SavedStudyLesson['ratings']): string[] =>
  cardIds.filter(id => !ratings?.[id]);

// A review stage's result from the lesson's ratings: Good and Easy count as
// right, Again and Hard make the card one to come back to in later stages.
export const reviewStageResult = (cardIds: string[], ratings: SavedStudyLesson['ratings']) => {
  let rightCount = 0;
  const hardIds: string[] = [];
  for (const id of cardIds) {
    const r = ratings?.[id];
    if (r === 'GOOD' || r === 'EASY') rightCount++;
    if (r === 'AGAIN' || r === 'HARD') hardIds.push(id);
  }
  return { rightCount, totalCount: cardIds.length, hardIds };
};

export const completeLessonStage = (
  lesson: SavedStudyLesson,
  stageIndex: number,
  result: StageCompletionInput,
  nowIso: string = new Date().toISOString(),
): SavedStudyLesson => {
  if (stageIndex < 0 || stageIndex >= lesson.stages.length) return lesson;
  const targetStage = lesson.stages[stageIndex];
  const nextStages = lesson.stages.map((s, idx) =>
    idx === stageIndex
      ? {
          ...s,
          completed: true,
          rightCount: result.rightCount,
          totalCount: result.totalCount,
        }
      : s,
  );

  const mergedHard = Array.from(
    new Set([...lesson.hardCardIds, ...(result.hardIds || [])]),
  );

  let reviewedCount = lesson.reviewedCount;
  let quizRight = lesson.quizRight;
  let quizTotal = lesson.quizTotal;
  let storyRight = lesson.storyRight ?? 0;
  let storyTotal = lesson.storyTotal ?? 0;
  let clozeRight = lesson.clozeRight;
  let clozeTotal = lesson.clozeTotal;

  if (targetStage.kind === 'review') {
    reviewedCount = nextStages
      .filter(s => s.kind === 'review' && s.completed)
      .reduce((sum, s) => sum + (s.totalCount ?? s.targetCount), 0);
  } else if (targetStage.kind === 'quiz') {
    quizRight = result.rightCount;
    quizTotal = result.totalCount;
  } else if (targetStage.kind === 'story') {
    storyRight = result.rightCount;
    storyTotal = result.totalCount;
  } else if (targetStage.kind === 'cloze') {
    clozeRight = result.rightCount;
    clozeTotal = result.totalCount;
  }

  const nextIndex = nextStages.findIndex(s => !s.completed);
  const allDone = nextIndex === -1;

  return {
    ...lesson,
    stages: nextStages,
    currentStageIndex: allDone ? nextStages.length - 1 : nextIndex,
    status: allDone ? 'completed' : 'in_progress',
    reviewedCount,
    quizRight,
    quizTotal,
    storyRight,
    storyTotal,
    clozeRight,
    clozeTotal,
    hardCardIds: mergedHard,
    elapsedSeconds: Math.max(0, lesson.elapsedSeconds + Math.max(0, result.addedSeconds || 0)),
    ...(allDone ? { completedAt: lesson.completedAt || nowIso } : {}),
    updatedAt: nowIso,
  };
};

// --- Stage 3: Novel Cohesive Passage (Transfer to Unseen Context) ------------

const rehydrateLessonCard = (
  cardId: string,
  byId: Map<string, Flashcard>,
  lesson: SavedStudyLesson,
): Flashcard | undefined => {
  const live = byId.get(cardId);
  if (live) return live;
  const snap = lesson.words.find(w => w.cardId === cardId);
  if (!snap) return undefined;
  return {
    id: snap.cardId,
    deckId: 'lesson',
    front: snap.front,
    back: snap.back,
    ...(snap.partOfSpeech ? { partOfSpeech: snap.partOfSpeech } : {}),
    ...(snap.sentence ? { sourceSentence: snap.sentence } : {}),
    repetition: 0,
    easinessFactor: 2.5,
    interval: 0,
    dueDate: lesson.createdAt,
    createdAt: lesson.createdAt,
    updatedAt: lesson.updatedAt,
  };
};

// Picks the lesson words that benefit most from seeing a fresh, unfamiliar
// context: words marked hard/missed in earlier stages first, then new or
// low-stability words.
export const pickLessonPassageCards = (
  lesson: SavedStudyLesson,
  allCards: readonly Flashcard[],
  limitOverride?: number,
): Flashcard[] => {
  const byId = new Map(allCards.filter(c => !c.isDeleted).map(c => [c.id, c]));
  const storyStage = lesson.stages.find(s => s.kind === 'story');
  const limit = limitOverride ?? storyStage?.targetCount ?? Math.min(6, lesson.cardIds.length);
  const hardSet = new Set(lesson.hardCardIds);

  const candidates = lesson.cardIds
    .map(id => rehydrateLessonCard(id, byId, lesson))
    .filter((c): c is Flashcard => !!c && !!c.front.trim() && !!c.back.trim());

  const hardFirst = candidates.filter(c => hardSet.has(c.id));
  const rest = candidates
    .filter(c => !hardSet.has(c.id))
    .sort((a, b) => {
      const aNew = isNewCard(a) ? 0 : 1;
      const bNew = isNewCard(b) ? 0 : 1;
      if (aNew !== bNew) return aNew - bNew;
      return stabilityOf(a) - stabilityOf(b);
    });

  return [...hardFirst, ...rest].slice(0, Math.max(1, limit));
};

export const buildLessonPassagePrompt = (
  cards: readonly Flashcard[],
  places?: Map<string, CardPlace[]>,
  userLevel = 'B1-B2',
  sourceLabelFa?: string,
): string => {
  const wordLines = cards.map((c, i) => {
    const knownSentence =
      places?.get(c.id)?.find(p => p.sentence?.trim())?.sentence?.trim() ||
      c.sourceSentence?.trim();
    return `${i + 1}. ${c.front.trim()}${c.partOfSpeech ? ` (${c.partOfSpeech})` : ''} — sense: ${c.back.trim()}${
      knownSentence ? `\n   Old sentence (DO NOT reuse this context): "${knownSentence}"` : ''
    }`;
  });

  return `Write a fresh, cohesive short English passage or everyday story (90 to 145 words, CEFR ${userLevel}) for a Persian learner${
    sourceLabelFa ? ` (studying "${sourceLabelFa}")` : ''
  }.
The goal is CONTEXT TRANSFER: weave EVERY target word below naturally into ONE connected, believable new situation that is clearly DIFFERENT from the learner's old sentences, so they recognize the words in an unseen context.
Wrap the FIRST occurrence of each target word in double brackets as [[base_word|surface_form_in_sentence]], for example [[harbor|harbors]] or [[reluctant|reluctant]].

Target words:
${wordLines.join('\n')}

Return ONLY one JSON object:
{
  "titleFa": "یک عنوان کوتاه و طبیعی فارسی برای این متن تازه",
  "story": "The fresh English passage containing [[base_word|surface]] markers...",
  "translationFa": "ترجمهٔ روان و دقیق کل متن به فارسی"
}`;
};

// Offline / zero-key fallback: prefers card example sentences different from
// the book sentence when available, so even without AI the learner meets an
// alternate sentence where possible.
export const offlineLessonPassage = (
  cards: Flashcard[],
  places?: Map<string, CardPlace[]>,
): SavedMicroStory | null => {
  if (cards.length === 0) return null;
  const adjusted = cards.map(c => {
    const bookSent = places?.get(c.id)?.find(p => p.sentence?.trim())?.sentence?.trim() || c.sourceSentence?.trim();
    const altExample = (c.exampleSentenceTarget || []).find(
      ex => ex.trim() && ex.trim().toLowerCase() !== (bookSent || '').toLowerCase(),
    );
    return altExample ? { ...c, sourceSentence: altExample } : c;
  });
  const built = offlineMicroStory('این جلسه', adjusted, altExampleMap(adjusted, places));
  if (!built) return null;
  return {
    ...built,
    titleFa: 'متن تمرینی واژه‌های جلسه (آفلاین)',
  };
};

const altExampleMap = (
  adjusted: Flashcard[],
  places?: Map<string, CardPlace[]>,
): Map<string, CardPlace[]> | undefined => {
  if (!places) return undefined;
  const out = new Map<string, CardPlace[]>();
  for (const c of adjusted) {
    const hasAlt = (c.exampleSentenceTarget || []).some(ex => ex.trim() === c.sourceSentence?.trim());
    if (!hasAlt) {
      const p = places.get(c.id);
      if (p) out.set(c.id, p);
    }
  }
  return out;
};

export const generateLessonPassage = async (opts: {
  lesson: SavedStudyLesson;
  allCards: readonly Flashcard[];
  places?: Map<string, CardPlace[]>;
  aiOptions?: AiRequestOptions;
  userLevel?: string;
  generate?: (prompt: string) => Promise<string>;
}): Promise<SavedMicroStory | null> => {
  const chosen = pickLessonPassageCards(opts.lesson, opts.allCards);
  if (chosen.length === 0) return null;
  const runGenerate =
    opts.generate ||
    (async (prompt: string) => (await aiGenerate(opts.aiOptions, { contents: prompt }, 'practice')).text);
  try {
    const prompt = buildLessonPassagePrompt(
      chosen,
      opts.places,
      opts.userLevel || 'B1-B2',
      opts.lesson.sourceLabelFa,
    );
    const raw = parseJsonFromAiResponse(await runGenerate(prompt)) as {
      titleFa?: string;
      story?: string;
      translationFa?: string;
    } | null;
    const built = parseMicroStory(raw, opts.lesson.titleFa, chosen);
    if (built && built.blanks.length >= Math.min(2, chosen.length)) {
      return built;
    }
  } catch {
    // Offline or no AI key: fall through to deterministic passage.
  }
  return offlineLessonPassage(chosen, opts.places);
};

// --- Stage 4: Active Orthographic & Audio Consolidation ----------------------

export interface LessonClozeItem {
  cardId: string;
  front: string;
  back: string;
  cloze: Cloze | null;
  options: string[]; // 4 choices kept only as a secondary step-2 hint if the learner is stuck
  correctOption: string;
}

// Builds a non-spoiling orthographic mask for step-1 hint (e.g. "harbor" -> "h _ _ _ _ r").
export const clozeHintMask = (answer: string): string => {
  const clean = answer.trim();
  if (!clean) return '';
  return clean
    .split(/\s+/)
    .map(word => {
      const chars = Array.from(word);
      if (chars.length <= 2) return `${chars[0]} _`;
      if (chars.length <= 4) return `${chars[0]} ${Array(chars.length - 1).fill('_').join(' ')}`;
      return `${chars[0]} ${Array(chars.length - 2).fill('_').join(' ')} ${chars[chars.length - 1]}`;
    })
    .join('   ');
};

// Builds the final consolidation items for the lesson, putting words marked
// hard/missed during earlier stages (review, quiz, or novel passage) first so
// nothing stays half-learned.
export const buildLessonClozeItems = (
  lesson: SavedStudyLesson,
  allCards: Flashcard[],
  places?: Map<string, CardPlace[]>,
  random: () => number = Math.random,
): LessonClozeItem[] => {
  const byId = new Map(allCards.filter(c => !c.isDeleted).map(c => [c.id, c]));
  const clozeStage = lesson.stages.find(s => s.kind === 'cloze');
  const limit = clozeStage?.targetCount || Math.min(8, lesson.cardIds.length);
  const hardSet = new Set(lesson.hardCardIds);

  const orderedIds = [
    ...lesson.cardIds.filter(id => hardSet.has(id)),
    ...lesson.cardIds.filter(id => !hardSet.has(id)),
  ].slice(0, limit);

  const pool = allCards.filter(c => !c.isDeleted && c.front.trim());

  return orderedIds.map(cardId => {
    const liveCard = byId.get(cardId);
    const snap = lesson.words.find(w => w.cardId === cardId);
    const front = liveCard?.front.trim() || snap?.front || '';
    const back = liveCard?.back.trim() || snap?.back || '';
    const placeSentences = places?.get(cardId)?.map(p => p.sentence) || [];
    const cloze = liveCard
      ? clozeFor(liveCard, placeSentences)
      : snap?.sentence
        ? clozeFor(
            {
              front,
              kind: 'word',
              sourceSentence: snap.sentence,
              exampleSentenceTarget: [],
            },
            [],
          )
        : null;

    const correctOption = cloze ? cloze.answer : front;
    const distractors = pool
      .filter(
        c =>
          c.id !== cardId &&
          c.front.trim().toLowerCase() !== front.toLowerCase() &&
          c.front.trim().toLowerCase() !== correctOption.toLowerCase(),
      )
      .sort(() => random() - 0.5)
      .slice(0, 3)
      .map(c => c.front.trim());

    const options = [correctOption, ...distractors];
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }

    return {
      cardId,
      front,
      back,
      cloze,
      options,
      correctOption,
    };
  });
};

export interface DayLessonsGroup {
  day: string;
  lessons: SavedStudyLesson[];
}

export const liveStudyLessons = (lessons: SavedStudyLesson[]): SavedStudyLesson[] =>
  lessons
    .filter(l => !l.isDeleted)
    .sort((a, b) => (b.startedAt || b.createdAt).localeCompare(a.startedAt || a.createdAt));

export const lessonsByDay = (lessons: SavedStudyLesson[]): DayLessonsGroup[] => {
  const groups = new Map<string, SavedStudyLesson[]>();
  for (const lesson of liveStudyLessons(lessons)) {
    const list = groups.get(lesson.day) || [];
    list.push(lesson);
    groups.set(lesson.day, list);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, list]) => ({ day, lessons: list }));
};

export const todayOpenLesson = (
  lessons: SavedStudyLesson[],
  today: string,
): SavedStudyLesson | undefined =>
  liveStudyLessons(lessons).find(l => l.day === today && l.status === 'in_progress');

export const formatLessonDayFa = (day: string, today: string): string => {
  const parts = day.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return day;
  const date = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  const formatted = date.toLocaleDateString('fa-IR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return day === today ? `امروز · ${formatted}` : formatted;
};
