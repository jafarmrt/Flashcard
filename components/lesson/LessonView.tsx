// File: /components/lesson/LessonView.tsx
// Structured timed daily study lessons (30, 45, or 60 minutes) combining:
//   1. Active FSRS review (StudyView)
//   2. Mixed 4-choice quiz (QuizPractice)
//   3. Transfer into a novel cohesive passage (LessonStoryStage)
//   4. Active orthographic & audio consolidation with progressive hints (LessonClozeStage)
// Every lesson is saved under its calendar day (`studyLessons`) so the learner
// can resume, inspect, re-review, or re-test any day's lesson.

import { searchMatcher } from '../../services/persianText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Flashcard,
  LessonDuration,
  Occurrence,
  PerformanceRating,
  PracticeAnswer,
  SavedMicroStory,
  SavedStudyLesson,
  Settings,
  Source,
} from '../../types';
import type { AiRequestOptions } from '../../services/geminiService';
import type { CardPlace } from '../../services/library';
import { aiSpeechWithMeta } from '../../services/aiSpeech';
import { bookQuiz } from '../../services/bookQuiz';
import { dayString } from '../../services/calendar';
import { blankOf, checkCloze } from '../../services/cloze';
import { fetchAudioData } from '../../services/dictionaryService';
import {
  buildLessonClozeItems,
  cardsForLessonSource,
  clozeHintMask,
  completeLessonStage,
  createStudyLesson,
  formatLessonDayFa,
  generateLessonPassage,
  LESSON_BLUEPRINTS,
  LESSON_DURATIONS,
  lessonsByDay,
  nextLessonReplacement,
  pickLessonCards,
  reviewStageResult,
  todayOpenLesson,
  unratedCardIds,
  withLessonPassage,
  withLessonRating,
  withoutLessonRating,
  type LessonClozeItem,
  type LessonWordSource,
} from '../../services/studyLesson';
import { isSpeechSupported, speakText, stopSpeech } from '../../services/ttsService';
import { themeSummaries } from '../../services/wordThemes';
import { QuizPractice, type QuizFirstAnswer } from '../practice/QuizPractice';
import { StudyView } from '../StudyView';
import { fa, Icon } from '../common/ui';

interface LessonViewProps {
  cards: Flashcard[];
  sources: Source[];
  occurrences: Occurrence[];
  settings: Settings;
  places: Map<string, CardPlace[]>;
  practice: PracticeAnswer[];
  lessons: SavedStudyLesson[];
  aiOptions?: AiRequestOptions;
  initialDuration?: LessonDuration | null;
  onConsumeInitialDuration?: () => void;
  onSaveLesson: (lesson: SavedStudyLesson) => Promise<void> | void;
  onDeleteLesson: (lessonId: string) => Promise<void> | void;
  onPracticeAnswer: (cardId: string, right: boolean, chose?: string) => void;
  onQuizMiss: (cardId: string) => void; // a miss outside review brings the card back tomorrow (srsService bringBack)
  newCardsLeft?: number; // new cards the daily cap still allows today
  onReviewLessonCards: (cardIds: string[]) => void;
  onBackToToday: () => void;
}

type ScreenMode = 'home' | 'runner' | 'summary' | 'replay-quiz';

const sameWord = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

const formatClockFa = (seconds: number): string => {
  const mins = Math.floor(Math.max(0, seconds) / 60);
  const secs = Math.floor(Math.max(0, seconds) % 60);
  return `${fa(mins)}:${secs < 10 ? `۰${fa(secs)}` : fa(secs)}`;
};

const playWordAudio = async (word: string, audioSrc?: string) => {
  const clean = word.trim();
  if (!clean) return;
  if (audioSrc) {
    try {
      const src = /^(data|blob):/.test(audioSrc) ? audioSrc : await fetchAudioData(audioSrc);
      const audio = new Audio(src);
      await audio.play();
      return;
    } catch {
      // Fall back to speech synthesis below.
    }
  }
  speakText(clean, { rate: 0.92 });
};

// Stage 1 / 2: the lesson's review is the app's own review (StudyView) with
// its rules: a card missed comes back after ten others, a new card is asked
// twice, typed meanings are checked, a rating can be undone.
const LessonReviewStage: React.FC<{
  cardIds: string[];
  cardsById: Map<string, Flashcard>;
  lesson: SavedStudyLesson;
  places: Map<string, CardPlace[]>;
  allCards: Flashcard[];
  aiOptions?: AiRequestOptions;
  onRated: (cardId: string, rating: PerformanceRating) => void;
  onUndone: (cardId: string) => void;
  onExit: () => void;
}> = ({ cardIds, cardsById, lesson, places, allCards, aiOptions, onRated, onUndone, onExit }) => {
  const [cards] = useState(() =>
    unratedCardIds(cardIds, lesson.ratings)
      .map(id => cardsById.get(id))
      .filter((c): c is Flashcard => !!c),
  );

  const finishedOnArrival = useRef(cards.length === 0);
  useEffect(() => {
    if (finishedOnArrival.current) {
      finishedOnArrival.current = false;
      onExit();
    }
  }, [onExit]);
  if (cards.length === 0) return null;

  return (
    <StudyView
      cards={cards}
      initialMode="auto"
      places={places}
      allCards={allCards}
      aiOptions={aiOptions}
      onRated={(id, rating, first) => {
        if (first) onRated(id, rating);
      }}
      onUndone={(id, first) => {
        if (first) onUndone(id);
      }}
      onExit={() => onExit()}
      finishLabel="ادامهٔ جلسه"
      aboveTabs
      logSource="lesson"
    />
  );
};

// Stage 3: Novel Cohesive Passage — encounters lesson words in a brand-new,
// connected passage outside their original book sentence (transfer learning).
const LessonStoryStage: React.FC<{
  lesson: SavedStudyLesson;
  allCards: Flashcard[];
  places: Map<string, CardPlace[]>;
  settings: Settings;
  aiOptions?: AiRequestOptions;
  onPersistPassage: (passage: SavedMicroStory) => Promise<void> | void;
  onPracticeAnswer: (cardId: string, right: boolean, chose?: string) => void;
  onQuizMiss: (cardId: string) => void;
  onFinishStage: (result: { rightCount: number; totalCount: number; hardIds: string[] }) => void;
}> = ({
  lesson,
  allCards,
  places,
  settings,
  aiOptions,
  onPersistPassage,
  onPracticeAnswer,
  onQuizMiss,
  onFinishStage,
}) => {
  const [story, setStory] = useState<SavedMicroStory | null>(() => lesson.passage || null);
  const [loading, setLoading] = useState<boolean>(() => !lesson.passage);
  const [activeBlank, setActiveBlank] = useState(0);
  const [solved, setSolved] = useState<Map<number, string>>(() => new Map());
  const [wrongTry, setWrongTry] = useState<{ blankIndex: number; chosenWord: string } | null>(null);
  const [reported, setReported] = useState<Set<number>>(() => new Set());
  const [firstTryRight, setFirstTryRight] = useState(0);
  const [showTranslation, setShowTranslation] = useState(false);
  const [speakingStory, setSpeakingStory] = useState(false);

  const hardSetRef = useRef<Set<string>>(new Set());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const meaningsByLower = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of lesson.words) map.set(w.front.trim().toLowerCase(), w.back);
    for (const c of allCards) {
      if (!c.isDeleted) map.set(c.front.trim().toLowerCase(), c.back);
    }
    return map;
  }, [lesson.words, allCards]);

  useEffect(() => () => {
    stopSpeech();
    audioRef.current?.pause();
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (lesson.passage) {
      setStory(lesson.passage);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    generateLessonPassage({
      lesson,
      allCards,
      places,
      aiOptions,
      userLevel: settings.userLevel,
    })
      .then(built => {
        if (!alive) return;
        if (built && built.blanks.length > 0) {
          setStory(built);
          void onPersistPassage(built);
        } else {
          setStory(null);
        }
      })
      .catch(() => {
        if (alive) setStory(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // Generate at most once when entering the stage for this lesson.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  const fullStoryText = useMemo(() => {
    if (!story) return '';
    return story.segments.map(seg => (seg.kind === 'text' ? seg.text : seg.surface)).join('');
  }, [story]);

  const handleListenPassage = async () => {
    if (!fullStoryText.trim()) return;
    if (speakingStory) {
      stopSpeech();
      audioRef.current?.pause();
      setSpeakingStory(false);
      return;
    }
    const preferAi = settings.readAloudVoice === 'ai' || settings.driveVoice === 'ai';
    if (preferAi) {
      setSpeakingStory(true);
      try {
        const { blob } = await aiSpeechWithMeta(fullStoryText, settings);
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = audioRef.current || (audioRef.current = new Audio());
        audio.onended = () => setSpeakingStory(false);
        audio.onerror = () => setSpeakingStory(false);
        audio.src = url;
        await audio.play();
        return;
      } catch {
        setSpeakingStory(false);
      }
    }
    if (isSpeechSupported()) {
      setSpeakingStory(true);
      speakText(fullStoryText, {
        rate: 0.92,
        onEnd: () => setSpeakingStory(false),
        onError: () => setSpeakingStory(false),
      });
    }
  };

  if (loading) {
    return (
      <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-stone-200/80 dark:border-slate-700 flex flex-col items-center gap-3 text-center">
        <p className="text-base font-bold text-ink dark:text-white">
          در حال نوشتن متن تازهٔ هم‌بافت با واژه‌های این جلسه…
        </p>
        <p className="text-sm text-ink-muted dark:text-slate-400 max-w-md leading-relaxed">
          واژه‌های جلسه در یک موقعیت جدید و متفاوت از جمله‌های قبلی چیده می‌شوند تا بازشناسی آن‌ها در بافت تازه سنجیده شود.
        </p>
      </section>
    );
  }

  if (!story || story.blanks.length === 0) {
    return (
      <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-stone-200/80 dark:border-slate-700 text-center flex flex-col gap-4">
        <p className="text-sm text-ink-muted dark:text-slate-300">
          ساختن متن تازه برای این واژه‌ها ممکن نشد؛ به گام تثبیت پایانی برویم.
        </p>
        <button
          type="button"
          onClick={() => onFinishStage({ rightCount: 0, totalCount: 0, hardIds: [] })}
          className="self-center min-h-[48px] px-6 rounded-2xl bg-brand-500 text-white font-bold"
        >
          ادامه به تثبیت پایانی
        </button>
      </section>
    );
  }

  const totalBlanks = story.blanks.length;
  const allDone = solved.size >= totalBlanks;
  const currentBlank =
    story.blanks[activeBlank] || story.blanks.find(b => !solved.has(b.blankIndex));
  const usedWordsLower = new Set(
    Array.from(solved.keys())
      .map(idx => story.blanks[idx]?.targetWord.toLowerCase())
      .filter((w): w is string => !!w),
  );

  const handlePickWord = (word: string) => {
    if (allDone || !currentBlank) return;
    const idx = currentBlank.blankIndex;
    if (solved.has(idx)) return;

    const isRight = sameWord(word, currentBlank.targetWord);
    if (!reported.has(idx)) {
      setReported(prev => new Set(prev).add(idx));
      if (isRight) {
        setFirstTryRight(n => n + 1);
      } else {
        hardSetRef.current.add(currentBlank.cardId);
        onQuizMiss(currentBlank.cardId);
      }
      onPracticeAnswer(currentBlank.cardId, isRight, isRight ? undefined : word);
    }

    if (isRight) {
      const nextSolved = new Map(solved);
      nextSolved.set(idx, currentBlank.surface);
      setSolved(nextSolved);
      setWrongTry(null);
      const nextOpen = story.blanks.find(b => !nextSolved.has(b.blankIndex));
      if (nextOpen) setActiveBlank(nextOpen.blankIndex);
    } else {
      setWrongTry({ blankIndex: idx, chosenWord: word });
    }
  };

  const wrongChosenMeaning = wrongTry
    ? meaningsByLower.get(wrongTry.chosenWord.toLowerCase())
    : undefined;
  const canListen = Boolean(
    fullStoryText &&
      (isSpeechSupported() || settings.readAloudVoice === 'ai' || settings.driveVoice === 'ai'),
  );

  return (
    <section className="bg-white dark:bg-slate-800 rounded-3xl p-5 sm:p-8 border border-stone-200/80 dark:border-slate-700 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-ink dark:text-white">
            {story.titleFa}
          </h2>
          <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5 tabular-nums">
            مواجهه در بافت تازه · {fa(solved.size)} از {fa(totalBlanks)} جای خالی
            {!story.byAi ? ' · حالت آفلاین' : ''}
          </p>
        </div>
      </div>

      <div className="h-2 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
        <div
          className="h-full bg-brand-500 rounded-full transition-opacity duration-200"
          style={{ width: `${(solved.size / totalBlanks) * 100}%` }}
        />
      </div>

      <div
        dir="ltr"
        className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-4 sm:p-6 font-read text-base sm:text-lg leading-9 text-left text-ink dark:text-slate-100"
      >
        {story.segments.map((seg, i) => {
          if (seg.kind === 'text') return <span key={i}>{seg.text}</span>;
          const isSolved = solved.has(seg.blankIndex);
          const isCurrent = !allDone && currentBlank?.blankIndex === seg.blankIndex;
          if (isSolved) {
            return (
              <span
                key={i}
                className="inline-block mx-1 px-2.5 py-0.5 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200 font-bold"
              >
                {solved.get(seg.blankIndex)}
              </span>
            );
          }
          return (
            <button
              key={i}
              type="button"
              onClick={() => {
                setActiveBlank(seg.blankIndex);
                setWrongTry(null);
              }}
              aria-label={`جای خالی ${fa(seg.blankIndex + 1)}`}
              className={`inline-flex items-center justify-center mx-1 min-h-[38px] min-w-[80px] px-3 py-0.5 rounded-xl border-2 font-en text-sm font-bold align-baseline transition-colors ${
                isCurrent
                  ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-200'
                  : 'border-dashed border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:border-brand-400'
              }`}
            >
              {seg.blankIndex + 1}
            </button>
          );
        })}
      </div>

      {!allDone && currentBlank && (
        <div className="flex flex-col gap-3">
          {wrongTry && wrongTry.blankIndex === currentBlank.blankIndex && (
            <p
              role="status"
              className="rounded-2xl bg-amber-50 dark:bg-amber-900/30 text-amber-900 dark:text-amber-100 px-4 py-3 text-sm leading-7"
            >
              <bdi dir="ltr" className="font-en font-bold">
                {wrongTry.chosenWord}
              </bdi>
              {wrongChosenMeaning ? <> یعنی «{wrongChosenMeaning}»؛ </> : ' برای این جمله مناسب نیست؛ '}
              این‌جا واژه‌ای با مفهوم «<b>{currentBlank.hintFa}</b>» لازم است.
            </p>
          )}

          <p className="text-sm text-ink-muted dark:text-slate-400">
            واژهٔ مناسب برای جای خالی شمارهٔ{' '}
            <b className="tabular-nums text-ink dark:text-white">{fa(currentBlank.blankIndex + 1)}</b> را از بانک واژه انتخاب کن:
          </p>

          <div dir="ltr" className="flex flex-wrap gap-2.5">
            {story.wordBank.map(word => {
              const used = usedWordsLower.has(word.toLowerCase());
              const justWrong =
                wrongTry?.blankIndex === currentBlank.blankIndex &&
                sameWord(wrongTry.chosenWord, word);
              return (
                <button
                  key={word}
                  type="button"
                  disabled={used}
                  onClick={() => handlePickWord(word)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl border-2 font-en text-base font-bold transition-colors whitespace-nowrap ${
                    used
                      ? 'border-stone-200 dark:border-slate-700 bg-stone-100 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 line-through cursor-not-allowed'
                      : justWrong
                        ? 'border-red-400 bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200'
                        : 'border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-700/60 text-ink dark:text-white hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-900/30'
                  }`}
                >
                  {word}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {allDone && (
        <div className="rounded-2xl border border-stone-200 dark:border-slate-700 p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              متن تازه کامل شد · {fa(firstTryRight)} از {fa(totalBlanks)} در تلاش اول درست
            </p>
            <div className="flex flex-wrap gap-2">
              {canListen && (
                <button
                  type="button"
                  onClick={() => void handleListenPassage()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl text-sm font-bold text-brand-700 dark:text-brand-200 bg-brand-50 dark:bg-brand-900/40 hover:bg-brand-100 dark:hover:bg-brand-900/60 transition-colors whitespace-nowrap"
                >
                  {speakingStory ? <Icon.Pause size={18} /> : <Icon.Speaker size={18} />}
                  <span>{speakingStory ? 'توقف صدا' : 'شنیدن متن'}</span>
                </button>
              )}
              {story.translationFa && (
                <button
                  type="button"
                  onClick={() => setShowTranslation(v => !v)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl text-sm font-bold text-ink dark:text-slate-200 border border-stone-200 dark:border-slate-600 hover:bg-stone-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  <Icon.Translate size={18} />
                  <span>{showTranslation ? 'پنهان کردن ترجمه' : 'ترجمهٔ فارسی'}</span>
                </button>
              )}
            </div>
          </div>

          {showTranslation && story.translationFa && (
            <p className="text-sm leading-7 text-ink dark:text-slate-200 bg-stone-50 dark:bg-slate-900/50 rounded-xl p-3.5">
              {story.translationFa}
            </p>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                audioRef.current?.pause();
                onFinishStage({
                  rightCount: firstTryRight,
                  totalCount: totalBlanks,
                  hardIds: Array.from(hardSetRef.current),
                });
              }}
              className="min-h-[50px] px-7 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold whitespace-nowrap"
            >
              ادامه به تثبیت پایانی
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

// Stage 4: Active Orthographic & Audio Consolidation — requires active recall
// and spelling first (no upfront 4-choice buttons spoiling retrieval!), with
// progressive hints (1: letter mask, 2: choices) if the learner is stuck.
const LessonClozeStage: React.FC<{
  items: LessonClozeItem[];
  cardsById: Map<string, Flashcard>;
  onPracticeAnswer: (cardId: string, right: boolean, chose?: string) => void;
  onQuizMiss: (cardId: string) => void;
  onFinishStage: (result: { rightCount: number; totalCount: number; hardIds: string[] }) => void;
}> = ({ items: offered, cardsById, onPracticeAnswer, onQuizMiss, onFinishStage }) => {
  const [items] = useState(offered);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [hintStep, setHintStep] = useState<0 | 1 | 2>(0);
  const [checked, setChecked] = useState<{
    status: 'correct' | 'close' | 'wrong';
    chosen: string;
  } | null>(null);
  const [rightCount, setRightCount] = useState(0);
  const hardSetRef = useRef<Set<string>>(new Set());
  const reportedRef = useRef<Set<number>>(new Set());

  const item = items[index];

  const evaluate = (answerText: string, fromChoices = false) => {
    if (!item || checked) return;
    const clean = answerText.trim();
    if (!clean) return;

    let status: 'correct' | 'close' | 'wrong';
    if (item.cloze) {
      status = checkCloze(clean, item.cloze, item.front);
    } else {
      status = clean.toLowerCase() === item.correctOption.toLowerCase() ? 'correct' : 'wrong';
    }

    const activeRecallSuccess = (status === 'correct' || status === 'close') && !fromChoices && hintStep < 2;
    if (activeRecallSuccess) {
      setRightCount(n => n + 1);
    } else {
      hardSetRef.current.add(item.cardId);
    }

    if (!reportedRef.current.has(index)) {
      reportedRef.current.add(index);
      const isRight = status === 'correct' || status === 'close';
      onPracticeAnswer(item.cardId, isRight && !fromChoices, isRight ? undefined : clean);
      if (!isRight) onQuizMiss(item.cardId);
    }

    setChecked({ status, chosen: clean });
  };

  const handleNext = () => {
    if (!checked) return;
    if (index + 1 < items.length) {
      setIndex(i => i + 1);
      setTyped('');
      setHintStep(0);
      setChecked(null);
    } else {
      onFinishStage({
        rightCount,
        totalCount: items.length,
        hardIds: Array.from(hardSetRef.current),
      });
    }
  };

  if (!item) {
    return (
      <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 text-center flex flex-col gap-4">
        <p className="text-sm text-ink-muted dark:text-slate-300">
          برای این واژه‌ها جمله‌ای برای جای خالی پیدا نشد.
        </p>
        <button
          type="button"
          onClick={() => onFinishStage({ rightCount: 0, totalCount: 0, hardIds: [] })}
          className="self-center min-h-[48px] px-6 rounded-2xl bg-brand-500 text-white font-bold"
        >
          ثبت و پایان جلسه
        </button>
      </section>
    );
  }

  const liveCard = cardsById.get(item.cardId);
  const letterCount = item.correctOption.replace(/\s+/g, '').length;

  return (
    <section className="bg-white dark:bg-slate-800 rounded-3xl p-5 sm:p-8 border border-stone-200/80 dark:border-slate-700 flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <div className="flex-1 h-2 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
          <div
            className="h-full bg-brand-500 rounded-full transition-opacity duration-200"
            style={{ width: `${((index + (checked ? 1 : 0)) / items.length) * 100}%` }}
          />
        </div>
        <span className="text-xs text-ink-muted dark:text-slate-400 whitespace-nowrap tabular-nums">
          تثبیت فعال {fa(index + 1)} از {fa(items.length)}
        </span>
      </div>

      <div className="text-center flex flex-col gap-2">
        <p className="text-xs text-ink-muted dark:text-slate-400">
          واژهٔ انگلیسی هم‌معنی با عبارت زیر را بنویس:
        </p>
        <div className="flex items-center justify-center gap-2">
          <h3 className="text-2xl font-extrabold text-ink dark:text-white">{item.back}</h3>
          <button
            type="button"
            onClick={() => void playWordAudio(item.front, liveCard?.audioSrc)}
            title="شنیدن تلفظ واژه"
            aria-label="شنیدن تلفظ واژه"
            className="min-h-[40px] min-w-[40px] rounded-full bg-stone-100 dark:bg-slate-700 text-brand-700 dark:text-brand-300 hover:bg-brand-50 flex items-center justify-center transition-colors"
          >
            <Icon.Speaker size={18} />
          </button>
        </div>

        {item.cloze ? (
          <p
            dir="ltr"
            className="font-read text-lg sm:text-xl leading-relaxed text-slate-800 dark:text-slate-100 mt-2 max-w-2xl mx-auto"
          >
            {item.cloze.before}
            <span className="inline-block font-bold text-brand-700 dark:text-brand-300 underline decoration-2 underline-offset-4 px-1">
              {checked ? item.cloze.answer : blankOf(item.cloze.answer)}
            </span>
            {item.cloze.after}
          </p>
        ) : (
          <p dir="ltr" className="font-en text-base text-ink-muted dark:text-slate-400 mt-1">
            {checked ? item.front : blankOf(item.front)}
          </p>
        )}

        {!checked && hintStep >= 1 && (
          <p dir="ltr" className="font-mono text-sm font-bold text-brand-700 dark:text-brand-300 mt-1 tracking-wider">
            {clozeHintMask(item.correctOption)}{' '}
            <span dir="rtl" className="font-fa font-normal text-xs text-ink-muted dark:text-slate-400 ms-2">
              ({fa(letterCount)} حرف)
            </span>
          </p>
        )}
      </div>

      {!checked ? (
        <div className="flex flex-col gap-3">
          <form
            onSubmit={e => {
              e.preventDefault();
              evaluate(typed, false);
            }}
            className="flex items-center gap-2"
          >
            <label htmlFor="lesson-cloze-input" className="sr-only">
              نوشتن واژهٔ انگلیسی
            </label>
            <input
              id="lesson-cloze-input"
              type="text"
              dir="ltr"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder="املای واژه را بنویس…"
              className="flex-1 min-h-[48px] px-4 rounded-2xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 font-en text-base text-ink dark:text-white focus:border-brand-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!typed.trim()}
              className="min-h-[48px] px-6 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-sm disabled:opacity-40 whitespace-nowrap"
            >
              بررسی
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {hintStep === 0 ? (
              <button
                type="button"
                onClick={() => setHintStep(1)}
                className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-ink-muted dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                راهنمایی حروف اول و آخر
              </button>
            ) : hintStep === 1 && item.options.length > 1 ? (
              <button
                type="button"
                onClick={() => {
                  hardSetRef.current.add(item.cardId);
                  setHintStep(2);
                }}
                className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                یادم نیامد · نمایش گزینه‌ها
              </button>
            ) : (
              <span />
            )}
          </div>

          {hintStep === 2 && item.options.length > 1 && (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {item.options.map(opt => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => evaluate(opt, true)}
                  dir="ltr"
                  className="min-h-[48px] px-4 rounded-2xl border border-stone-200 dark:border-slate-600 bg-stone-50 hover:bg-brand-50 dark:bg-slate-700/50 dark:hover:bg-slate-700 font-en font-semibold text-base text-ink dark:text-white transition-colors"
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 pt-3 border-t border-stone-200/80 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <p
              role="status"
              className={`font-bold text-base ${
                checked.status === 'correct'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : checked.status === 'close'
                    ? 'text-amber-800 dark:text-amber-200'
                    : 'text-red-700 dark:text-red-300'
              }`}
            >
              {checked.status === 'correct'
                ? 'دقیق و درست بود'
                : checked.status === 'close'
                  ? `نزدیک بود · املای دقیق: ${item.correctOption}`
                  : `پاسخ درست: ${item.correctOption}`}
            </p>
            <button
              type="button"
              onClick={() => void playWordAudio(item.front, liveCard?.audioSrc)}
              aria-label="پخش تلفظ"
              className="min-h-[40px] min-w-[40px] rounded-full text-slate-500 hover:text-brand-600 dark:text-slate-300 flex items-center justify-center"
            >
              <Icon.Speaker size={18} />
            </button>
          </div>
          <button
            type="button"
            onClick={handleNext}
            className="min-h-[52px] px-8 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold whitespace-nowrap"
          >
            {index + 1 < items.length ? 'جملهٔ بعدی' : 'ثبت و پایان جلسه'}
          </button>
        </div>
      )}
    </section>
  );
};

export const LessonView: React.FC<LessonViewProps> = ({
  cards,
  sources,
  occurrences,
  settings,
  places,
  practice,
  lessons,
  aiOptions,
  initialDuration,
  onConsumeInitialDuration,
  onSaveLesson,
  onDeleteLesson,
  onPracticeAnswer,
  onQuizMiss,
  newCardsLeft,
  onReviewLessonCards,
  onBackToToday,
}) => {
  const today = dayString(new Date());
  const [selectedDuration, setSelectedDuration] = useState<LessonDuration>(initialDuration || 30);
  const [mode, setMode] = useState<ScreenMode>('home');
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [replayQuizLesson, setReplayQuizLesson] = useState<{
    title: string;
    cardIds: string[];
  } | null>(null);
  const [liveSeconds, setLiveSeconds] = useState(0);
  const stageStartedAtRef = useRef<number>(Date.now());
  const quizStatsRef = useRef<{ right: number; total: number; missed: Set<string> }>({
    right: 0,
    total: 0,
    missed: new Set(),
  });

  // Pre-lesson source & word list planner state
  const liveVocabCards = useMemo(
    () => cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim()),
    [cards],
  );
  const themes = useMemo(
    () => themeSummaries(liveVocabCards, settings.savedThemes || []).filter(t => t.cardCount > 0),
    [liveVocabCards, settings.savedThemes],
  );
  const sourcesWithCards = useMemo(() => {
    const liveIds = new Set(liveVocabCards.map(c => c.id));
    const counts = new Map<string, Set<string>>();
    for (const o of occurrences) {
      if (o.isDeleted || !liveIds.has(o.cardId)) continue;
      let set = counts.get(o.sourceId);
      if (!set) counts.set(o.sourceId, (set = new Set()));
      set.add(o.cardId);
    }
    return sources
      .filter(s => !s.isDeleted && (counts.get(s.id)?.size || 0) > 0)
      .map(s => ({ source: s, count: counts.get(s.id)!.size }));
  }, [sources, occurrences, liveVocabCards]);

  const [sourceKind, setSourceKind] = useState<'smart' | 'source' | 'theme'>('smart');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [selectedTheme, setSelectedTheme] = useState<string>('');
  const [showWordPreview, setShowWordPreview] = useState<boolean>(false);
  const [wordSearch, setWordSearch] = useState<string>('');

  const effectiveSource = useMemo<LessonWordSource>(() => {
    if (sourceKind === 'source') {
      return { kind: 'source', sourceId: selectedSourceId || sourcesWithCards[0]?.source.id || '' };
    }
    if (sourceKind === 'theme') {
      return { kind: 'theme', themeName: selectedTheme || themes[0]?.name || '' };
    }
    return { kind: 'smart' };
  }, [sourceKind, selectedSourceId, sourcesWithCards, selectedTheme, themes]);

  const sourceLabelFa = useMemo(() => {
    if (effectiveSource.kind === 'source') {
      const found = sourcesWithCards.find(s => s.source.id === effectiveSource.sourceId);
      return found ? `کتاب «${found.source.title}»` : undefined;
    }
    if (effectiveSource.kind === 'theme' && effectiveSource.themeName) {
      return `بستهٔ «${effectiveSource.themeName}»`;
    }
    return undefined;
  }, [effectiveSource, sourcesWithCards]);

  const sourcePool = useMemo(
    () => cardsForLessonSource(liveVocabCards, effectiveSource, occurrences),
    [liveVocabCards, effectiveSource, occurrences],
  );

  const blueprint = LESSON_BLUEPRINTS[selectedDuration];

  const computeDefaultIds = useCallback(
    (pool: Flashcard[], dur: LessonDuration) => {
      const bp = LESSON_BLUEPRINTS[dur];
      return pickLessonCards(
        pool,
        practice,
        bp.wordCount,
        bp.maxNewShare,
        new Date(),
        newCardsLeft,
      ).map(c => c.id);
    },
    [practice, newCardsLeft],
  );

  const [selectedWordIds, setSelectedWordIds] = useState<string[]>(() =>
    computeDefaultIds(liveVocabCards, initialDuration || 30),
  );
  const [skippedIds, setSkippedIds] = useState<Set<string>>(() => new Set());
  const [userCustomized, setUserCustomized] = useState<boolean>(false);

  const plannerKey = `${effectiveSource.kind}:${
    effectiveSource.kind === 'source'
      ? effectiveSource.sourceId
      : effectiveSource.kind === 'theme'
        ? effectiveSource.themeName
        : 'all'
  }:${selectedDuration}`;
  const prevPlannerKeyRef = useRef(plannerKey);

  useEffect(() => {
    if (prevPlannerKeyRef.current !== plannerKey) {
      prevPlannerKeyRef.current = plannerKey;
      setSelectedWordIds(computeDefaultIds(sourcePool, selectedDuration));
      setSkippedIds(new Set());
      setUserCustomized(false);
      return;
    }
    if (!userCustomized) {
      const poolSet = new Set(sourcePool.map(c => c.id));
      const nextDefault = computeDefaultIds(sourcePool, selectedDuration);
      if (
        nextDefault.length !== selectedWordIds.length ||
        selectedWordIds.some(id => !poolSet.has(id))
      ) {
        setSelectedWordIds(nextDefault);
      }
    }
  }, [plannerKey, sourcePool, selectedDuration, userCustomized, selectedWordIds, computeDefaultIds]);

  const cardsById = useMemo(
    () => new Map(cards.filter(c => !c.isDeleted).map(c => [c.id, c])),
    [cards],
  );

  const previewCards = useMemo(
    () => selectedWordIds.map(id => cardsById.get(id)).filter((c): c is Flashcard => !!c),
    [selectedWordIds, cardsById],
  );

  const handleSwapPreviewWord = (cardId: string) => {
    const currentSet = new Set<string>(selectedWordIds);
    const nextSkip = new Set<string>(skippedIds);
    nextSkip.add(cardId);
    const replacement = nextLessonReplacement(
      sourcePool,
      practice,
      currentSet,
      nextSkip,
      new Date(),
      newCardsLeft,
    );
    if (!replacement) return;
    setSkippedIds(nextSkip);
    setUserCustomized(true);
    setSelectedWordIds(prev => prev.map(id => (id === cardId ? replacement.id : id)));
  };

  const handleRemovePreviewWord = (cardId: string) => {
    setUserCustomized(true);
    setSelectedWordIds(prev => prev.filter(id => id !== cardId));
  };

  const handleAddPreviewWord = (card: Flashcard) => {
    if (selectedWordIds.includes(card.id)) return;
    setUserCustomized(true);
    setSelectedWordIds(prev => [...prev, card.id]);
    setWordSearch('');
  };

  const searchMatches = useMemo(() => {
    if (!wordSearch.trim()) return [];
    const matches = searchMatcher(wordSearch);
    const currentSet = new Set(selectedWordIds);
    return liveVocabCards
      .filter(
        c =>
          !currentSet.has(c.id) &&
          matches(c.front, c.back),
      )
      .slice(0, 6);
  }, [wordSearch, liveVocabCards, selectedWordIds]);

  const groupedLessons = useMemo(() => lessonsByDay(lessons), [lessons]);
  const openToday = useMemo(() => todayOpenLesson(lessons, today), [lessons, today]);
  const activeLesson = useMemo(
    () => lessons.find(l => l.id === activeLessonId && !l.isDeleted) || null,
    [lessons, activeLessonId],
  );

  // Consume deep-link duration from TodayView once on arrival.
  useEffect(() => {
    if (!initialDuration) return;
    setSelectedDuration(initialDuration);
    onConsumeInitialDuration?.();
  }, [initialDuration, onConsumeInitialDuration]);

  const activeLessonRef = useRef(activeLesson);
  activeLessonRef.current = activeLesson;
  const stageIndex = activeLesson?.currentStageIndex;

  useEffect(() => {
    if (mode !== 'runner' || !activeLessonId || stageIndex === undefined) return;
    const base = activeLessonRef.current?.elapsedSeconds || 0;
    stageStartedAtRef.current = Date.now();
    setLiveSeconds(base);
    const id = window.setInterval(() => {
      const delta = Math.floor((Date.now() - stageStartedAtRef.current) / 1000);
      setLiveSeconds(base + Math.max(0, delta));
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, activeLessonId, stageIndex]);

  const recordRating = useCallback(
    (cardId: string, rating: PerformanceRating) => {
      const lesson = activeLessonRef.current;
      const next = lesson && withLessonRating(lesson, cardId, rating);
      if (!next) return;
      activeLessonRef.current = next;
      void onSaveLesson(next);
    },
    [onSaveLesson],
  );

  const forgetRating = useCallback(
    (cardId: string) => {
      const lesson = activeLessonRef.current;
      if (!lesson) return;
      const next = withoutLessonRating(lesson, cardId);
      activeLessonRef.current = next;
      void onSaveLesson(next);
    },
    [onSaveLesson],
  );

  const persistLessonPassage = useCallback(
    async (passage: SavedMicroStory) => {
      const lesson = activeLessonRef.current;
      if (!lesson) return;
      const next = withLessonPassage(lesson, passage);
      activeLessonRef.current = next;
      await onSaveLesson(next);
    },
    [onSaveLesson],
  );

  const startNewLesson = async (duration: LessonDuration) => {
    const chosen =
      previewCards.length > 0
        ? previewCards
        : pickLessonCards(
            sourcePool,
            practice,
            LESSON_BLUEPRINTS[duration].wordCount,
            LESSON_BLUEPRINTS[duration].maxNewShare,
            new Date(),
            newCardsLeft,
          );
    const created = createStudyLesson({
      durationMinutes: duration,
      cards,
      chosenCards: chosen,
      sourceLabelFa,
      practice,
      places,
      today,
      newLeft: newCardsLeft,
    });
    if (!created) return;
    await onSaveLesson(created);
    setActiveLessonId(created.id);
    quizStatsRef.current = { right: 0, total: 0, missed: new Set() };
    setMode('runner');
  };

  const resumeLesson = (lesson: SavedStudyLesson) => {
    setActiveLessonId(lesson.id);
    quizStatsRef.current = { right: 0, total: 0, missed: new Set() };
    setMode(lesson.status === 'completed' ? 'summary' : 'runner');
  };

  const pauseAndExitRunner = async () => {
    const current = activeLessonRef.current;
    if (current && current.status === 'in_progress') {
      const added = Math.max(0, Math.floor((Date.now() - stageStartedAtRef.current) / 1000));
      if (added > 0) {
        await onSaveLesson({
          ...current,
          elapsedSeconds: current.elapsedSeconds + added,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    setMode('home');
  };

  const handleStageComplete = async (result: {
    rightCount: number;
    totalCount: number;
    hardIds: string[];
  }) => {
    const current = activeLessonRef.current;
    if (!current) return;
    const addedSeconds = Math.max(1, Math.floor((Date.now() - stageStartedAtRef.current) / 1000));
    const updated = completeLessonStage(current, current.currentStageIndex, {
      ...result,
      addedSeconds,
    });
    activeLessonRef.current = updated;
    await onSaveLesson(updated);
    stageStartedAtRef.current = Date.now();
    quizStatsRef.current = { right: 0, total: 0, missed: new Set() };
    if (updated.status === 'completed') {
      setMode('summary');
    }
  };

  const endReviewStage = () => {
    const lesson = activeLessonRef.current;
    const stage = lesson?.stages[lesson.currentStageIndex];
    if (!lesson || stage?.kind !== 'review') return;
    const left = unratedCardIds(stage.cardIds, lesson.ratings).filter(id => cardsById.has(id));
    if (left.length === 0) void handleStageComplete(reviewStageResult(stage.cardIds, lesson.ratings));
    else void pauseAndExitRunner();
  };

  const currentStage = activeLesson?.stages[activeLesson.currentStageIndex];
  const nextStageAfterCurrent = activeLesson?.stages[(activeLesson.currentStageIndex ?? 0) + 1];

  const stageQuizQuestions = useMemo(() => {
    if (mode !== 'runner' || !activeLesson || currentStage?.kind !== 'quiz') return [];
    return bookQuiz(cards, places, {
      count: currentStage.targetCount,
      only: new Set(currentStage.cardIds),
      mix: true,
      canSpeak: isSpeechSupported(),
    });
  }, [mode, activeLesson, currentStage, cards, places]);

  const stageClozeItems = useMemo(() => {
    if (mode !== 'runner' || !activeLesson || currentStage?.kind !== 'cloze') return [];
    return buildLessonClozeItems(activeLesson, cards, places);
  }, [mode, activeLesson, currentStage, cards, places]);

  const replayQuestions = useMemo(() => {
    if (mode !== 'replay-quiz' || !replayQuizLesson) return [];
    return bookQuiz(cards, places, {
      count: Math.min(18, replayQuizLesson.cardIds.length),
      only: new Set(replayQuizLesson.cardIds),
      mix: true,
      canSpeak: isSpeechSupported(),
    });
  }, [mode, replayQuizLesson, cards, places]);

  // Replay Quiz View
  if (mode === 'replay-quiz' && replayQuizLesson) {
    return (
      <div dir="rtl" className="font-fa flex flex-col gap-5 max-w-3xl mx-auto w-full">
        <header className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setReplayQuizLesson(null);
              setMode('home');
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 text-sm font-bold text-ink dark:text-white whitespace-nowrap"
          >
            <Icon.Back size={18} />
            <span>بازگشت به جلسه‌ها</span>
          </button>
          <h1 className="text-lg font-extrabold text-ink dark:text-white truncate">
            {replayQuizLesson.title}
          </h1>
        </header>

        {replayQuestions.length > 0 ? (
          <QuizPractice
            key={replayQuizLesson.cardIds.join(',')}
            questions={replayQuestions}
            aiOptions={aiOptions}
            onAnswer={(ans: QuizFirstAnswer) => {
              onPracticeAnswer(ans.cardId, ans.right, ans.chose);
              if (!ans.right) onQuizMiss(ans.cardId);
            }}
            onRetry={ids =>
              setReplayQuizLesson({
                title: 'تکرار واژه‌های دشوار همین آزمون',
                cardIds: ids,
              })
            }
            onDone={() => {
              setReplayQuizLesson(null);
              setMode('home');
            }}
          />
        ) : (
          <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 text-center flex flex-col gap-3">
            <p className="text-sm text-ink-muted dark:text-slate-300">
              برای ساخت آزمون چهارگزینه‌ای دست‌کم ۴ کارت واژه لازم است.
            </p>
            <button
              type="button"
              onClick={() => setMode('home')}
              className="self-center min-h-[44px] px-5 rounded-xl bg-brand-500 text-white font-bold text-sm"
            >
              بازگشت
            </button>
          </section>
        )}
      </div>
    );
  }

  // Active Lesson Runner View
  if (mode === 'runner' && activeLesson && currentStage) {
    const stageCols =
      activeLesson.stages.length >= 5
        ? 'sm:grid-cols-5'
        : activeLesson.stages.length === 4
          ? 'sm:grid-cols-4'
          : 'sm:grid-cols-3';

    return (
      <div dir="rtl" className="font-fa flex flex-col gap-5 max-w-3xl mx-auto w-full">
        <header className="bg-white dark:bg-slate-800 rounded-3xl p-4 sm:p-5 border border-stone-200/80 dark:border-slate-700 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => void pauseAndExitRunner()}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 dark:bg-slate-700 dark:hover:bg-slate-600 text-sm font-bold text-ink dark:text-white whitespace-nowrap"
            >
              <Icon.Back size={18} />
              <span>ذخیره و مکث</span>
            </button>
            <div className="text-center">
              <h1 className="text-base sm:text-lg font-extrabold text-ink dark:text-white">
                {activeLesson.titleFa}
              </h1>
              <p className="text-xs text-ink-muted dark:text-slate-400 tabular-nums">
                گام {fa(activeLesson.currentStageIndex + 1)} از {fa(activeLesson.stages.length)} · {currentStage.titleFa}
              </p>
            </div>
            <span className="text-sm font-bold text-brand-700 dark:text-brand-300 tabular-nums whitespace-nowrap">
              {formatClockFa(liveSeconds)} / {fa(activeLesson.durationMinutes)} دقیقه
            </span>
          </div>

          <ol className={`hidden sm:grid grid-cols-1 gap-2 text-xs ${stageCols}`}>
            {activeLesson.stages.map((st, idx) => {
              const isCurrent = idx === activeLesson.currentStageIndex;
              return (
                <li
                  key={st.id}
                  className={`rounded-xl px-3 py-2 border transition-colors truncate ${
                    st.completed
                      ? 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 font-bold'
                      : isCurrent
                        ? 'bg-brand-50 dark:bg-brand-900/40 border-brand-400 text-brand-800 dark:text-brand-100 font-bold'
                        : 'bg-stone-50 dark:bg-slate-900/50 border-stone-200/70 dark:border-slate-700 text-ink-muted dark:text-slate-400'
                  }`}
                >
                  {st.completed ? '✓ ' : `${fa(idx + 1)}. `}
                  {st.titleFa}
                </li>
              );
            })}
          </ol>
        </header>

        {currentStage.kind === 'review' && (
          <LessonReviewStage
            key={currentStage.id}
            cardIds={currentStage.cardIds}
            cardsById={cardsById}
            lesson={activeLesson}
            places={places}
            allCards={cards}
            aiOptions={aiOptions}
            onRated={recordRating}
            onUndone={forgetRating}
            onExit={endReviewStage}
          />
        )}

        {currentStage.kind === 'quiz' &&
          (stageQuizQuestions.length > 0 ? (
            <QuizPractice
              key={currentStage.id}
              questions={stageQuizQuestions}
              aiOptions={aiOptions}
              doneLabel={
                nextStageAfterCurrent?.kind === 'story'
                  ? 'ادامه به متن تازه'
                  : 'ادامه به گام تثبیت'
              }
              onAnswer={(ans: QuizFirstAnswer) => {
                quizStatsRef.current.total += 1;
                if (ans.right) quizStatsRef.current.right += 1;
                else quizStatsRef.current.missed.add(ans.cardId);
                onPracticeAnswer(ans.cardId, ans.right, ans.chose);
                if (!ans.right) onQuizMiss(ans.cardId);
              }}
              onRetry={() => {
                void handleStageComplete({
                  rightCount: quizStatsRef.current.right,
                  totalCount: quizStatsRef.current.total || stageQuizQuestions.length,
                  hardIds: Array.from(quizStatsRef.current.missed),
                });
              }}
              onDone={() => {
                void handleStageComplete({
                  rightCount: quizStatsRef.current.right,
                  totalCount: quizStatsRef.current.total || stageQuizQuestions.length,
                  hardIds: Array.from(quizStatsRef.current.missed),
                });
              }}
            />
          ) : (
            <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 text-center flex flex-col gap-4">
              <p className="text-sm text-ink-muted dark:text-slate-300">
                تعداد واژه‌ها برای آزمون چهارگزینه‌ای کافی نبود؛ به گام بعدی برویم.
              </p>
              <button
                type="button"
                onClick={() =>
                  void handleStageComplete({ rightCount: 0, totalCount: 0, hardIds: [] })
                }
                className="self-center min-h-[48px] px-6 rounded-2xl bg-brand-500 text-white font-bold"
              >
                ادامه به گام بعدی
              </button>
            </section>
          ))}

        {currentStage.kind === 'story' && (
          <LessonStoryStage
            key={currentStage.id}
            lesson={activeLesson}
            allCards={cards}
            places={places}
            settings={settings}
            aiOptions={aiOptions}
            onPersistPassage={persistLessonPassage}
            onPracticeAnswer={onPracticeAnswer}
            onQuizMiss={onQuizMiss}
            onFinishStage={res => void handleStageComplete(res)}
          />
        )}

        {currentStage.kind === 'cloze' && (
          <LessonClozeStage
            key={currentStage.id}
            items={stageClozeItems}
            cardsById={cardsById}
            onPracticeAnswer={onPracticeAnswer}
            onQuizMiss={onQuizMiss}
            onFinishStage={res => void handleStageComplete(res)}
          />
        )}
      </div>
    );
  }

  // Completed Lesson Summary View
  if (mode === 'summary' && activeLesson) {
    const hardWords = activeLesson.words.filter(w => activeLesson.hardCardIds.includes(w.cardId));
    const minutesSpent = Math.max(1, Math.round(activeLesson.elapsedSeconds / 60));
    const hasStoryStat = (activeLesson.storyTotal ?? 0) > 0;

    return (
      <div dir="rtl" className="font-fa flex flex-col gap-5 max-w-3xl mx-auto w-full">
        <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-stone-200/80 dark:border-slate-700 flex flex-col gap-5">
          <div className="text-center flex flex-col gap-1.5">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              ✓ ثبت‌شده در کارنامهٔ {formatLessonDayFa(activeLesson.day, today)}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink dark:text-white">
              {activeLesson.titleFa} کامل شد
            </h1>
            <p className="text-sm text-ink-muted dark:text-slate-400 tabular-nums">
              {fa(activeLesson.cardIds.length)} واژه مرور شد
              {activeLesson.sourceLabelFa ? ` · ${activeLesson.sourceLabelFa}` : ''}
              {' · '}زمان ثبت‌شده: حدود {fa(minutesSpent)} دقیقه
            </p>
          </div>

          <div
            className={`grid gap-3 text-center ${
              hasStoryStat ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
            }`}
          >
            <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-3.5">
              <p className="text-xl font-extrabold text-ink dark:text-white tabular-nums">
                {fa(activeLesson.reviewedCount || activeLesson.cardIds.length)}
              </p>
              <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5">مرور واژه</p>
            </div>
            <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-3.5">
              <p className="text-xl font-extrabold text-ink dark:text-white tabular-nums">
                {activeLesson.quizTotal > 0
                  ? `${fa(activeLesson.quizRight)} از ${fa(activeLesson.quizTotal)}`
                  : '—'}
              </p>
              <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5">آزمون چهارگزینه‌ای</p>
            </div>
            {hasStoryStat && (
              <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-3.5">
                <p className="text-xl font-extrabold text-ink dark:text-white tabular-nums">
                  {fa(activeLesson.storyRight ?? 0)} از {fa(activeLesson.storyTotal ?? 0)}
                </p>
                <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5">متن تازهٔ هم‌بافت</p>
              </div>
            )}
            <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-3.5">
              <p className="text-xl font-extrabold text-ink dark:text-white tabular-nums">
                {activeLesson.clozeTotal > 0
                  ? `${fa(activeLesson.clozeRight)} از ${fa(activeLesson.clozeTotal)}`
                  : '—'}
              </p>
              <p className="text-xs text-ink-muted dark:text-slate-400 mt-0.5">تثبیت فعال املایی</p>
            </div>
          </div>

          {hardWords.length > 0 && (
            <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-900/25 p-4 flex flex-col gap-2.5">
              <h2 className="text-sm font-bold text-ink dark:text-white">
                واژه‌هایی که در این جلسه نیاز به دقت بیشتر داشتند ({fa(hardWords.length)})
              </h2>
              <ul className="divide-y divide-amber-200/60 dark:divide-amber-800/50">
                {hardWords.map(w => (
                  <li key={w.cardId} className="py-2 flex items-baseline justify-between gap-3 text-sm">
                    <span dir="ltr" className="font-read font-bold text-ink dark:text-white">
                      {w.front}
                    </span>
                    <span className="text-ink-muted dark:text-slate-200">{w.back}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            {hardWords.length >= 1 && cards.length >= 4 && (
              <button
                type="button"
                onClick={() => {
                  setReplayQuizLesson({
                    title: `آزمون واژه‌های دشوار · ${activeLesson.titleFa}`,
                    cardIds: hardWords.map(w => w.cardId),
                  });
                  setMode('replay-quiz');
                }}
                className="min-h-[48px] px-5 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-sm whitespace-nowrap"
              >
                آزمون دوباره از واژه‌های دشوار
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('home')}
              className="min-h-[48px] px-5 rounded-2xl bg-stone-100 hover:bg-stone-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-ink dark:text-white font-bold text-sm whitespace-nowrap"
            >
              مشاهدهٔ جلسه‌های ثبت‌شده
            </button>
            <button
              type="button"
              onClick={onBackToToday}
              className="min-h-[48px] px-5 rounded-2xl border border-stone-200 dark:border-slate-600 text-ink dark:text-slate-200 font-bold text-sm whitespace-nowrap"
            >
              صفحهٔ امروز
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Home / Planner + Recorded Daily Lessons Archive
  const availableCount = previewCards.length;
  const sourceTabClass = (on: boolean) =>
    `min-h-[40px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
      on
        ? 'bg-brand-500 text-white'
        : 'bg-stone-100 hover:bg-stone-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-ink dark:text-slate-200'
    }`;

  return (
    <div dir="rtl" className="font-fa flex flex-col gap-6 max-w-4xl mx-auto w-full">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-ink dark:text-white">
            جلسهٔ آموزشی زمان‌بندی‌شده
          </h1>
          <p className="text-sm text-ink-muted dark:text-slate-400 mt-1">
            چرخهٔ چهارمرحله‌ای مرور فعال، آزمون، متن تازهٔ هم‌بافت و تثبیت املایی؛ ثبت‌شده به نام هر روز و قابل مرور دوباره.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToToday}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 text-sm font-bold text-ink dark:text-slate-100 hover:border-brand-400 transition-colors whitespace-nowrap"
        >
          <Icon.Back size={18} />
          <span>امروز</span>
        </button>
      </header>

      {openToday && (
        <section className="rounded-3xl bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-800/70 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex flex-col gap-1">
            <h2 className="text-base sm:text-lg font-extrabold text-ink dark:text-white">
              جلسهٔ نیمه‌کارهٔ امروز آمادهٔ ادامه است
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted dark:text-slate-300 tabular-nums">
              {openToday.titleFa}
              {openToday.sourceLabelFa ? ` · ${openToday.sourceLabelFa}` : ''} · گام{' '}
              {fa(openToday.currentStageIndex + 1)} از {fa(openToday.stages.length)} ·{' '}
              {fa(openToday.cardIds.length)} واژه
            </p>
          </div>
          <button
            type="button"
            onClick={() => resumeLesson(openToday)}
            className="min-h-[48px] px-6 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold text-sm whitespace-nowrap"
          >
            ادامهٔ جلسهٔ امروز
          </button>
        </section>
      )}

      <section className="bg-white dark:bg-slate-800 rounded-3xl p-5 sm:p-7 border border-stone-200/80 dark:border-slate-700 flex flex-col gap-5">
        <div>
          <h2 className="text-lg font-extrabold text-ink dark:text-white">
            ساخت جلسهٔ آموزشی تازه از واژه‌هایت
          </h2>
          <p className="text-sm text-ink-muted dark:text-slate-400 mt-1">
            مدت جلسه و منبع واژه‌ها را انتخاب کن؛ پیش از شروع هم می‌توانی فهرست واژه‌های جلسه را ببینی یا تغییر دهی.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {LESSON_DURATIONS.map(dur => {
            const bp = LESSON_BLUEPRINTS[dur];
            const active = selectedDuration === dur;
            return (
              <button
                key={dur}
                type="button"
                onClick={() => setSelectedDuration(dur)}
                aria-pressed={active}
                className={`text-right rounded-2xl p-4 border-2 transition-colors flex flex-col gap-1.5 min-h-[104px] ${
                  active
                    ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-900/30'
                    : 'border-stone-200/80 dark:border-slate-700 bg-stone-50/70 dark:bg-slate-900/40 hover:border-brand-300'
                }`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-extrabold text-ink dark:text-white tabular-nums whitespace-nowrap">
                    {fa(dur)} دقیقه
                  </span>
                  <span className="text-xs font-bold text-brand-700 dark:text-brand-300 tabular-nums whitespace-nowrap">
                    {fa(Math.min(sourcePool.length, bp.wordCount))} واژه
                  </span>
                </span>
                <span className="text-xs text-ink-muted dark:text-slate-300 leading-relaxed">
                  {bp.taglineFa}
                </span>
              </button>
            );
          })}
        </div>

        {/* Source Selection & Pre-Start Word List Control */}
        <div className="flex flex-col gap-3 pt-2 border-t border-stone-100 dark:border-slate-700/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink dark:text-white">منبع واژه‌های جلسه</span>
            <div role="group" aria-label="منبع واژه‌های جلسه" className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSourceKind('smart')}
                aria-pressed={sourceKind === 'smart'}
                className={sourceTabClass(sourceKind === 'smart')}
              >
                چیدمان هوشمند
              </button>
              {sourcesWithCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('source');
                    if (!selectedSourceId && sourcesWithCards[0]) {
                      setSelectedSourceId(sourcesWithCards[0].source.id);
                    }
                    setShowWordPreview(true);
                  }}
                  aria-pressed={sourceKind === 'source'}
                  className={sourceTabClass(sourceKind === 'source')}
                >
                  از یک کتاب
                </button>
              )}
              {themes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('theme');
                    if (!selectedTheme && themes[0]) setSelectedTheme(themes[0].name);
                    setShowWordPreview(true);
                  }}
                  aria-pressed={sourceKind === 'theme'}
                  className={sourceTabClass(sourceKind === 'theme')}
                >
                  از بستهٔ موضوعی
                </button>
              )}
            </div>
          </div>

          {sourceKind === 'source' && sourcesWithCards.length > 0 && (
            <select
              aria-label="انتخاب کتاب برای جلسه"
              value={effectiveSource.kind === 'source' ? effectiveSource.sourceId : ''}
              onChange={e => setSelectedSourceId(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-ink dark:text-white text-sm"
            >
              {sourcesWithCards.map(({ source: s, count }) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({fa(count)} واژه)
                </option>
              ))}
            </select>
          )}

          {sourceKind === 'theme' && themes.length > 0 && (
            <select
              aria-label="انتخاب بستهٔ موضوعی برای جلسه"
              value={effectiveSource.kind === 'theme' ? effectiveSource.themeName : ''}
              onChange={e => setSelectedTheme(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-ink dark:text-white text-sm"
            >
              {themes.map(t => (
                <option key={t.name} value={t.name}>
                  بستهٔ «{t.name}» ({fa(t.cardCount)} واژه)
                </option>
              ))}
            </select>
          )}

          {liveVocabCards.length > 0 && (
            <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/50 border border-stone-200/70 dark:border-slate-700/70 p-3.5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p
                  dir="ltr"
                  className="font-en text-xs text-ink-muted dark:text-slate-300 truncate flex-1 min-w-[12rem] text-left"
                >
                  {previewCards.length > 0
                    ? previewCards.map(c => c.front).join(' · ')
                    : 'واژه‌ای برای این منبع پیدا نشد'}
                </p>
                <div className="flex items-center gap-2">
                  {userCustomized && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWordIds(computeDefaultIds(sourcePool, selectedDuration));
                        setSkippedIds(new Set());
                        setUserCustomized(false);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-ink dark:text-slate-200 whitespace-nowrap"
                    >
                      بازنشانی چیدمان
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowWordPreview(v => !v)}
                    aria-expanded={showWordPreview}
                    className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-brand-700 dark:text-brand-300 whitespace-nowrap"
                  >
                    {showWordPreview ? 'بستن پیش‌نمایش واژه‌ها' : `پیش‌نمایش واژه‌ها (${fa(previewCards.length)})`}
                  </button>
                </div>
              </div>

              {showWordPreview && (
                <div className="pt-2.5 border-t border-stone-200/70 dark:border-slate-700/70 flex flex-col gap-3">
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {previewCards.map(card => (
                      <li
                        key={card.id}
                        className="rounded-xl bg-white dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p dir="ltr" className="font-read font-bold text-sm text-ink dark:text-white truncate text-left">
                            {card.front}
                          </p>
                          <p className="text-xs text-ink-muted dark:text-slate-400 truncate">
                            {card.back}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {sourcePool.length > previewCards.length && (
                            <button
                              type="button"
                              onClick={() => handleSwapPreviewWord(card.id)}
                              aria-label={`تعویض ${card.front}`}
                              className="min-h-[36px] px-2.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-xs font-bold text-ink dark:text-slate-200 whitespace-nowrap"
                            >
                              تعویض
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemovePreviewWord(card.id)}
                            aria-label={`حذف ${card.front} از این جلسه`}
                            className="min-h-[36px] min-w-[36px] rounded-lg bg-stone-100 hover:bg-red-50 dark:bg-slate-700 dark:hover:bg-red-900/30 text-ink-muted hover:text-red-700 dark:text-slate-300 flex items-center justify-center"
                          >
                            <Icon.Close size={14} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-col gap-2">
                    <input
                      type="search"
                      dir="auto"
                      value={wordSearch}
                      onChange={e => setWordSearch(e.target.value)}
                      placeholder="افزودن دستی واژه به این جلسه…"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-stone-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-ink dark:text-white focus:border-brand-500 focus:outline-none"
                    />
                    {searchMatches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {searchMatches.map(match => (
                          <button
                            key={match.id}
                            type="button"
                            onClick={() => handleAddPreviewWord(match)}
                            className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-brand-400 text-xs text-ink dark:text-white inline-flex items-center gap-1.5"
                          >
                            <Icon.Plus size={14} className="text-brand-600 dark:text-brand-300" />
                            <bdi dir="ltr" className="font-en font-bold">
                              {match.front}
                            </bdi>
                            <span className="text-ink-muted dark:text-slate-400">({match.back})</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-4">
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-bold text-ink dark:text-white">
              برنامهٔ {blueprint.titleFa} ({fa(availableCount)} واژه
              {sourceLabelFa ? ` · ${sourceLabelFa}` : ''})
            </p>
            <p className="text-xs text-ink-muted dark:text-slate-400">
              {blueprint.stageSummaryFa} · ثبت خودکار در تاریخ {formatLessonDayFa(today, today)}
            </p>
          </div>
        </div>
        {/* In reach from the top of the screen: the choices above have
            defaults, so most lessons start without reading them. */}
        <button
          type="button"
          disabled={availableCount === 0}
          onClick={() => void startNewLesson(selectedDuration)}
          className="sticky z-10 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-6 shadow-lg sm:self-start min-h-[52px] px-7 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold text-base disabled:bg-stone-300 dark:disabled:bg-slate-600 whitespace-nowrap transition-colors"
        >
          شروع و ثبت آموزش ({fa(selectedDuration)} دقیقه)
        </button>
      </section>

      <section aria-label="جلسه‌های آموزشی ثبت‌شده" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-extrabold text-ink dark:text-white">
            آموزش‌های ثبت‌شدهٔ روزانه
          </h2>
          <span className="text-xs text-ink-muted dark:text-slate-400 tabular-nums">
            {fa(groupedLessons.reduce((n, g) => n + g.lessons.length, 0))} جلسه
          </span>
        </div>

        {groupedLessons.length === 0 ? (
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-stone-200/80 dark:border-slate-700 text-sm text-ink-muted dark:text-slate-400 leading-relaxed">
            هنوز جلسهٔ آموزشی ثبت نشده است. با شروع هر جلسهٔ ۳۰، ۴۵ یا ۶۰ دقیقه‌ای، واژه‌ها، متن تازه و نتیجهٔ آزمون همان روز اینجا ثبت می‌شود تا هر زمان خواستی دوباره مرورش کنی.
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {groupedLessons.map(group => (
              <div key={group.day} className="flex flex-col gap-2.5">
                <h3 className="text-sm font-bold text-ink-muted dark:text-slate-300 px-1">
                  {formatLessonDayFa(group.day, today)}
                </h3>
                <div className="flex flex-col gap-3">
                  {group.lessons.map(lesson => {
                    const expanded = expandedLessonId === lesson.id;
                    const doneStages = lesson.stages.filter(s => s.completed).length;
                    return (
                      <article
                        key={lesson.id}
                        className="bg-white dark:bg-slate-800 rounded-3xl p-5 border border-stone-200/80 dark:border-slate-700 flex flex-col gap-3.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                              <h4 className="text-base font-extrabold text-ink dark:text-white">
                                {lesson.titleFa}
                              </h4>
                              {lesson.sourceLabelFa && (
                                <>
                                  <span className="text-xs text-ink-muted dark:text-slate-400">·</span>
                                  <span className="text-xs text-ink-muted dark:text-slate-300">
                                    {lesson.sourceLabelFa}
                                  </span>
                                </>
                              )}
                              <span className="text-xs text-ink-muted dark:text-slate-400">·</span>
                              <span
                                className={`text-xs font-bold ${
                                  lesson.status === 'completed'
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : 'text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {lesson.status === 'completed'
                                  ? '✓ تکمیل‌شده'
                                  : `نیمه‌کاره (گام ${fa(doneStages + 1)} از ${fa(lesson.stages.length)})`}
                              </span>
                            </div>
                            <p className="text-xs text-ink-muted dark:text-slate-400 tabular-nums">
                              {fa(lesson.cardIds.length)} واژه
                              {lesson.quizTotal > 0 && ` · آزمون ${fa(lesson.quizRight)} از ${fa(lesson.quizTotal)}`}
                              {(lesson.storyTotal ?? 0) > 0 &&
                                ` · متن تازه ${fa(lesson.storyRight ?? 0)} از ${fa(lesson.storyTotal ?? 0)}`}
                              {lesson.clozeTotal > 0 && ` · تثبیت ${fa(lesson.clozeRight)} از ${fa(lesson.clozeTotal)}`}
                              {lesson.elapsedSeconds > 0 &&
                                ` · ${fa(Math.max(1, Math.round(lesson.elapsedSeconds / 60)))} دقیقه`}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {lesson.status === 'in_progress' && (
                              <button
                                type="button"
                                onClick={() => resumeLesson(lesson)}
                                className="min-h-[40px] px-4 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold whitespace-nowrap"
                              >
                                ادامهٔ جلسه
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onReviewLessonCards(lesson.cardIds)}
                              className="min-h-[40px] px-3.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-ink dark:text-white text-xs font-bold whitespace-nowrap"
                            >
                              مرور واژه‌های این جلسه
                            </button>
                            {cards.length >= 4 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplayQuizLesson({
                                    title: `تکرار آزمون · ${lesson.titleFa}`,
                                    cardIds: lesson.cardIds,
                                  });
                                  setMode('replay-quiz');
                                }}
                                className="min-h-[40px] px-3.5 rounded-xl border border-stone-200 dark:border-slate-600 hover:border-brand-400 text-ink dark:text-slate-200 text-xs font-bold whitespace-nowrap"
                              >
                                تکرار آزمون
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedLessonId(expanded ? null : lesson.id)}
                              aria-expanded={expanded}
                              className="min-h-[40px] px-3 rounded-xl text-xs font-bold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-slate-700 whitespace-nowrap"
                            >
                              {expanded ? 'بستن واژه‌ها' : 'فهرست واژه‌ها'}
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="pt-3 border-t border-stone-200/80 dark:border-slate-700 flex flex-col gap-3">
                            {lesson.passage && (
                              <div className="rounded-2xl bg-stone-50 dark:bg-slate-900/60 p-3.5 flex flex-col gap-1.5">
                                <p className="text-xs font-bold text-ink dark:text-white">
                                  متن تازهٔ این جلسه: {lesson.passage.titleFa}
                                </p>
                                <p dir="ltr" className="font-read text-sm leading-relaxed text-slate-700 dark:text-slate-200 text-left">
                                  {lesson.passage.segments
                                    .map(s => (s.kind === 'text' ? s.text : s.surface))
                                    .join('')}
                                </p>
                              </div>
                            )}

                            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {lesson.words.map(w => {
                                const isHard = lesson.hardCardIds.includes(w.cardId);
                                return (
                                  <li
                                    key={w.cardId}
                                    className="rounded-xl bg-stone-50 dark:bg-slate-900/50 px-3.5 py-2.5 flex items-baseline justify-between gap-3 text-sm"
                                  >
                                    <span dir="ltr" className="font-read font-bold text-ink dark:text-white">
                                      {w.front}
                                    </span>
                                    <span className="text-xs text-ink-muted dark:text-slate-300 truncate">
                                      {w.back}
                                      {isHard ? ' · نیازمند تمرین' : ''}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                            <div className="flex justify-end">
                              {confirmDeleteId === lesson.id ? (
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="text-ink-muted dark:text-slate-400">این جلسه حذف شود؟</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void onDeleteLesson(lesson.id);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white font-bold whitespace-nowrap"
                                  >
                                    بله، حذف کن
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="min-h-[36px] px-3 rounded-lg bg-stone-200 dark:bg-slate-700 text-ink dark:text-white font-bold whitespace-nowrap"
                                  >
                                    انصراف
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(lesson.id)}
                                  className="min-h-[36px] px-3 rounded-lg text-xs text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 whitespace-nowrap"
                                >
                                  حذف از آرشیو
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default LessonView;
