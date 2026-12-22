// File: /services/drivingMode.ts
// Pure logic for Hands-Free Driving Mode ("حالت رانندگی"):
//   1. audiobook-style chapter & section selection, progress overview, and
//      exact listening spot persistence (Source.audioPosition);
//   2. continuous chapter-and-section progression across a book;
//   3. eyes-free audio flashcard script generation with Persian voice safety
//      (never feeding Persian script into an English-only synthesizer);
//   4. post-drive sentence bookmarks (synced via TextNote with by === 'drive')
//      and tappable candidate words for parking review;
//   5. localized display names for legacy English deck names.

import type { Chapter, Flashcard, Settings, Source, TextNote } from '../types';
import { speechProvider } from './aiSpeech';
import { cleanProseForExtraction } from './scriptText';

export const DRIVE_NOTE_BY = 'drive';

// Maps internal legacy English deck names ("Default Deck", "Imported Deck")
// to clean Persian display titles without mutating database keys expected by
// existing storage/import pipelines.
export const displayDeckName = (name: string): string => {
  const trimmed = (name || '').trim();
  if (trimmed === 'Default Deck') return 'کارت‌های دستی';
  if (trimmed === 'Imported Deck') return 'واردشده';
  return name;
};

export interface BookStepPosition {
  chapter: Chapter;
  chunk: number;
  chapterChanged: boolean;
}

export interface DriveStartPosition {
  chapter: Chapter;
  chunk: number;
  pieceIndex: number;
  sourceOfSpot: 'audio' | 'reading' | 'unread';
}

export interface ChapterAudioSummary {
  chapter: Chapter;
  orderNumber: number; // 1-based position in the book
  totalSections: number;
  completedSections: number;
  isComplete: boolean;
}

export interface BookAudioOverview {
  chapters: ChapterAudioSummary[];
  totalSections: number;
  completedSections: number;
}

export const orderedBookChapters = (sourceId: string, chapters: readonly Chapter[]): Chapter[] =>
  chapters
    .filter(c => !c.isDeleted && c.sourceId === sourceId)
    .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));

export const bookAudioOverview = (
  sourceId: string,
  chapters: readonly Chapter[],
): BookAudioOverview => {
  const list = orderedBookChapters(sourceId, chapters);
  let totalSections = 0;
  let completedSections = 0;
  const summaries: ChapterAudioSummary[] = list.map((chapter, idx) => {
    const count = Math.max(1, chapter.chunkCount);
    const done = chapter.completed.filter(i => i >= 0 && i < count).length;
    totalSections += count;
    completedSections += done;
    return {
      chapter,
      orderNumber: idx + 1,
      totalSections: count,
      completedSections: done,
      isComplete: done >= count,
    };
  });
  return { chapters: summaries, totalSections, completedSections };
};

// Resolves where audiobook listening starts for a given source:
//   1. where listening or reading stopped, whichever is newer: the exact
//      piece of `source.audioPosition`, or the section of `source.position`
//      (a book read on the phone after the last drive goes on from the
//      reading; the listening spot is kept when both are the same section);
//   2. the first unfinished section in chapter order (or chapter 1, section 1).
export const resolveDriveStartPosition = (
  source: Pick<Source, 'id' | 'position' | 'audioPosition'>,
  chapters: readonly Chapter[],
): DriveStartPosition | null => {
  const list = orderedBookChapters(source.id, chapters);
  if (list.length === 0) return null;

  const valid = (spot: { chapterId: string; chunk: number } | undefined) => {
    const found = spot && list.find(c => c.id === spot.chapterId);
    return found && spot!.chunk >= 0 && spot!.chunk < Math.max(1, found.chunkCount) ? found : undefined;
  };
  const audioAt = valid(source.audioPosition);
  const audio: DriveStartPosition | null = audioAt ? {
    chapter: audioAt,
    chunk: source.audioPosition!.chunk,
    pieceIndex: Math.max(0, Math.floor(source.audioPosition!.pieceIndex || 0)),
    sourceOfSpot: 'audio',
  } : null;
  const readingAt = valid(source.position);
  const reading: DriveStartPosition | null = readingAt
    ? { chapter: readingAt, chunk: source.position!.chunk, pieceIndex: 0, sourceOfSpot: 'reading' }
    : null;
  if (audio && reading) {
    const sameSection = audio.chapter.id === reading.chapter.id && audio.chunk === reading.chunk;
    const readAt = source.position!.at ? Date.parse(source.position!.at) : NaN;
    const heardAt = Date.parse(source.audioPosition!.updatedAt);
    // Without a time on the reading spot (older rows), listening wins as before.
    return !sameSection && readAt > heardAt ? reading : audio;
  }
  if (audio) return audio;
  if (reading) return reading;

  for (const ch of list) {
    const count = Math.max(1, ch.chunkCount);
    for (let i = 0; i < count; i++) {
      if (!ch.completed.includes(i)) {
        return { chapter: ch, chunk: i, pieceIndex: 0, sourceOfSpot: 'unread' };
      }
    }
  }
  return { chapter: list[0], chunk: 0, pieceIndex: 0, sourceOfSpot: 'unread' };
};

// Stamps a new audiobook listening position onto a Source row (no-op if identical).
export const withSavedAudioPosition = (
  source: Source,
  chapterId: string,
  chunk: number,
  pieceIndex: number,
  nowIso: string,
): Source | null => {
  const cleanChunk = Math.max(0, Math.floor(chunk));
  const cleanPiece = Math.max(0, Math.floor(pieceIndex));
  const prev = source.audioPosition;
  if (
    prev &&
    prev.chapterId === chapterId &&
    prev.chunk === cleanChunk &&
    (prev.pieceIndex || 0) === cleanPiece
  ) {
    return null;
  }
  return {
    ...source,
    audioPosition: {
      chapterId,
      chunk: cleanChunk,
      pieceIndex: cleanPiece,
      updatedAt: nowIso,
    },
    updatedAt: nowIso,
  };
};

// Advances to the next section within the current chapter, or chunk 0 of the
// next chapter when a chapter ends. Returns null only at the end of the book.
export const nextBookPosition = (
  sourceId: string,
  chapters: readonly Chapter[],
  chapterId: string,
  chunk: number,
): BookStepPosition | null => {
  const list = orderedBookChapters(sourceId, chapters);
  const idx = list.findIndex(c => c.id === chapterId);
  if (idx < 0) return null;
  const current = list[idx];
  if (chunk + 1 < current.chunkCount) {
    return { chapter: current, chunk: chunk + 1, chapterChanged: false };
  }
  for (let nextIdx = idx + 1; nextIdx < list.length; nextIdx++) {
    const nextChapter = list[nextIdx];
    if (nextChapter.chunkCount > 0) {
      return { chapter: nextChapter, chunk: 0, chapterChanged: true };
    }
  }
  return null;
};

// Steps backward one section (or to the last section of the previous chapter).
export const prevBookPosition = (
  sourceId: string,
  chapters: readonly Chapter[],
  chapterId: string,
  chunk: number,
): BookStepPosition | null => {
  const list = orderedBookChapters(sourceId, chapters);
  const idx = list.findIndex(c => c.id === chapterId);
  if (idx < 0) return null;
  const current = list[idx];
  if (chunk > 0) {
    return { chapter: current, chunk: chunk - 1, chapterChanged: false };
  }
  for (let prevIdx = idx - 1; prevIdx >= 0; prevIdx--) {
    const prevChapter = list[prevIdx];
    if (prevChapter.chunkCount > 0) {
      return { chapter: prevChapter, chunk: prevChapter.chunkCount - 1, chapterChanged: true };
    }
  }
  return null;
};

// Persian meaning can be spoken naturally when either:
//   - AI speech is active with Gemini (multilingual TTS handles Persian well), or
//   - the device exposes a Persian (`fa*`) Web Speech voice.
// OpenRouter's default Kokoro model and English-only Web Speech voices cannot
// pronounce Persian script, so we fall back cleanly to English definitions.
export const canSpeakPersianInDrive = (
  voice: 'device' | 'ai',
  settings: Partial<Settings>,
  hasFaDeviceVoice: boolean,
): boolean => {
  if (voice === 'ai' && speechProvider(settings) === 'gemini') return true;
  return hasFaDeviceVoice;
};

export type CardAudioPhase = 'listen' | 'think' | 'meaning' | 'repeat';

export type CardAudioStep =
  | { kind: 'en'; phase: 'listen' | 'repeat'; text: string; audioSrc?: string; slow?: boolean }
  | { kind: 'pause'; phase: 'think'; ms: number }
  | { kind: 'fa'; phase: 'meaning'; text: string }
  | { kind: 'en-def'; phase: 'meaning'; text: string };

export const pickCardSentence = (
  card: Pick<Flashcard, 'sourceSentence' | 'exampleSentenceTarget'>,
  places?: readonly { sentence?: string }[],
): string | undefined => {
  const fromPlace = places?.find(p => p.sentence?.trim())?.sentence?.trim();
  if (fromPlace) return fromPlace;
  if (card.sourceSentence?.trim()) return card.sourceSentence.trim();
  const ex = card.exampleSentenceTarget?.find(s => s.trim())?.trim();
  return ex || undefined;
};

export const buildCardAudioScript = (
  card: Pick<
    Flashcard,
    'front' | 'back' | 'definition' | 'sourceSentence' | 'exampleSentenceTarget' | 'audioSrc'
  >,
  places: readonly { sentence?: string }[] | undefined,
  opts: { pauseSeconds: number; canSpeakPersian: boolean },
): CardAudioStep[] => {
  const word = card.front.trim();
  if (!word) return [];

  const steps: CardAudioStep[] = [
    { kind: 'en', phase: 'listen', text: word, audioSrc: card.audioSrc },
  ];

  const sentence = pickCardSentence(card, places);
  if (sentence && sentence.toLowerCase() !== word.toLowerCase()) {
    steps.push({ kind: 'en', phase: 'listen', text: sentence });
  }

  const pauseMs = Math.max(1, Math.min(15, Math.round(opts.pauseSeconds || 5))) * 1000;
  steps.push({ kind: 'pause', phase: 'think', ms: pauseMs });

  const faMeaning = card.back.trim();
  const enDef = card.definition?.find(d => d.trim())?.trim();

  if (opts.canSpeakPersian && faMeaning) {
    steps.push({ kind: 'fa', phase: 'meaning', text: faMeaning });
  } else if (enDef) {
    steps.push({ kind: 'en-def', phase: 'meaning', text: enDef });
  }

  steps.push({
    kind: 'en',
    phase: 'repeat',
    text: word,
    audioSrc: card.audioSrc,
    slow: !opts.canSpeakPersian && !enDef,
  });

  return steps;
};

export const drivingBookmarksOf = (notes: readonly TextNote[]): TextNote[] =>
  notes
    .filter(n => !n.isDeleted && n.by === DRIVE_NOTE_BY && n.quote.trim().length > 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'had', 'has', 'was', 'were',
  'are', 'not', 'but', 'you', 'your', 'his', 'her', 'its', 'they', 'them', 'their', 'she',
  'him', 'who', 'what', 'when', 'where', 'which', 'while', 'into', 'onto', 'upon', 'over',
  'under', 'about', 'after', 'before', 'between', 'through', 'there', 'here', 'then', 'than',
  'very', 'just', 'only', 'also', 'more', 'most', 'some', 'such', 'each', 'other', 'been',
  'being', 'would', 'could', 'should', 'will', 'shall', 'might', 'must', 'said', 'says',
]);

const LATIN_WORD = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;

export interface BookmarkWordCandidate {
  word: string;
  normalized: string;
  existingCard?: Flashcard;
}

// Extracts distinct content words from a bookmarked sentence so the user can
// tap a word after parking to inspect its dictionary meaning or turn it into a card.
export const bookmarkCandidateWords = (
  quote: string,
  cards: readonly Flashcard[],
  knownTerms: ReadonlySet<string> = new Set(),
): BookmarkWordCandidate[] => {
  const cardByTerm = new Map<string, Flashcard>();
  for (const c of cards) {
    if (c.isDeleted) continue;
    const key = c.front.trim().toLowerCase();
    if (key && !cardByTerm.has(key)) cardByTerm.set(key, c);
  }

  const matches = cleanProseForExtraction(quote).match(LATIN_WORD) || [];
  const seen = new Set<string>();
  const out: BookmarkWordCandidate[] = [];

  for (const raw of matches) {
    const clean = raw.replace(/’/g, "'");
    const norm = clean.toLowerCase();
    if (norm.length < 3) continue;
    if (STOP_WORDS.has(norm)) continue;
    if (knownTerms.has(norm) && !cardByTerm.has(norm)) continue;
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push({
      word: clean,
      normalized: norm,
      existingCard: cardByTerm.get(norm),
    });
  }
  return out;
};

// The ways driving mode may speak one utterance, in the order tried: a
// recorded dictionary sound (an English headword, device voice), the AI
// voice (English; Persian only with Gemini, the one AI service that speaks
// it), then the device's speech. A way that fails falls to the next.
export type UtteranceWay = 'recorded' | 'ai' | 'device';
export const utteranceWays = (opts: {
  voice: 'ai' | 'device';
  lang: 'en-US' | 'fa-IR';
  hasRecording: boolean;
  provider: string;
}): UtteranceWay[] => {
  const ways: UtteranceWay[] = [];
  if (opts.hasRecording && opts.voice === 'device' && opts.lang === 'en-US') ways.push('recorded');
  if (opts.voice === 'ai' && (opts.lang === 'en-US' || opts.provider === 'gemini')) ways.push('ai');
  ways.push('device');
  return ways;
};

// How long the AI voice may keep a listener waiting. A request that hangs
// (a weak signal on the road) is given up by the app only after 70 seconds,
// and driving mode was silent all that time. The first late piece is waited
// for this long and then said with the device's voice; from there on the AI
// voice is only asked, not waited for, until it answers again.
export const AI_VOICE_PATIENCE_MS = 10_000;

export class AiVoicePatience {
  private late = false; // the last piece asked for has not come in time
  private waiting = 0; // requests without an answer yet

  constructor(private readonly patienceMs: number = AI_VOICE_PATIENCE_MS) {}

  // Ask the service for a piece not on the device? While it is late, one
  // request at a time is enough to see it come back.
  mayAsk(): boolean {
    return !this.late || this.waiting === 0;
  }

  // Waits for a piece: its result, or null when it is not there in time.
  // A failure rejects as it did.
  async wait<T>(asked: Promise<T>): Promise<T | null> {
    this.waiting++;
    const answer = asked.then(
      value => { this.waiting--; this.late = false; return value; },
      error => { this.waiting--; throw error; },
    );
    answer.catch(() => undefined); // it may fail after nobody waits for it any more
    if (this.late) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLate = new Promise<null>(resolve => { timer = setTimeout(() => { this.late = true; resolve(null); }, this.patienceMs); });
    try {
      return await Promise.race([answer, tooLate]);
    } finally {
      clearTimeout(timer);
    }
  }
}
