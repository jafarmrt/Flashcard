// File: /services/podcast.ts
// A word podcast for the car: an episode of 15 or 20 minutes made from the
// learner's own cards, spoken in English only (the learner asked for it),
// with the card's Persian meaning said after a word when the learner turns
// it on. The learner picks how it is told (a scenario). The AI writes the
// script in parts; this file chooses the words, asks for each part, turns
// the reply into segments and the segments into the steps a player speaks.
// Pure apart from `generatePodcastEpisode`, which calls the AI through a
// function it is given.

import type { CardPlace } from './library';
import type { Flashcard, Occurrence, PracticeAnswer } from '../types';
import { pickLessonCards } from './studyLesson';
import { heardOn } from './practiceLog';
import { dayString } from './calendar';
import { parseJsonFromAiResponse } from './geminiService';
import { cardHasTheme } from './wordThemes';

import type { PodcastEpisode, PodcastMinutes, PodcastScenario, PodcastSegment, PodcastSpeaker, PodcastWord } from '../types';
export type { PodcastEpisode, PodcastMinutes, PodcastScenario, PodcastSegment, PodcastSpeaker, PodcastWord };

export const PODCAST_SCENARIOS: { id: PodcastScenario; titleFa: string; hintFa: string }[] = [
  { id: 'story', titleFa: 'داستان', hintFa: 'یک داستان کامل که واژه‌های امروز در آن آمده، بعد واژه‌به‌واژه و یادآوری' },
  { id: 'dialogue', titleFa: 'گفت‌وگوی دو نفره', hintFa: 'دو گوینده با همین واژه‌ها گپ می‌زنند، توضیحشان می‌دهند و از هم می‌پرسند' },
  { id: 'coach', titleFa: 'مربی واژه', hintFa: 'هر واژه: معنی ساده، چند مثال، همنشین‌ها و یک پرسش یادآوری' },
  { id: 'book', titleFa: 'از کتاب‌های من', hintFa: 'جمله‌های کتاب‌های خودت که این واژه‌ها در آن‌ها بود، با توضیح و بازگویی ساده' },
];

export type PodcastWordSource =
  | { kind: 'smart' }
  | { kind: 'theme'; themeName: string }
  | { kind: 'source'; sourceId: string }
  | { kind: 'deck'; deckId: string };

// Spoken English runs at about 140 words a minute; the words left for the
// pauses, the slow words and the Persian meanings make up the rest.
export const SPOKEN_WORDS_PER_MINUTE = 140;
export const RECALL_PAUSE_SECONDS = 4;
export const wordsForMinutes = (minutes: PodcastMinutes): number => (minutes === 20 ? 14 : 10);

// Filters the learner's vocabulary to the chosen source before picking words.
export const cardsForPodcastSource = (
  cards: readonly Flashcard[],
  source: PodcastWordSource,
  occurrences: readonly Occurrence[] = [],
): Flashcard[] => {
  const live = cards.filter(c => !c.isDeleted && c.kind !== 'grammar' && c.front.trim() && c.back.trim());
  if (source.kind === 'smart') return live;
  if (source.kind === 'theme') {
    return source.themeName ? live.filter(c => cardHasTheme(c, source.themeName)) : [];
  }
  if (source.kind === 'deck') {
    return source.deckId ? live.filter(c => c.deckId === source.deckId) : [];
  }
  if (!source.sourceId) return [];
  const inSource = new Set(
    occurrences.filter(o => !o.isDeleted && o.sourceId === source.sourceId).map(o => o.cardId),
  );
  return live.filter(c => inSource.has(c.id));
};

// The episode's words: the same choice a timed lesson makes (words missed
// in quizzes, due reviews most fragile first, a few new ones, then the
// weakest learned), so the car repeats what is closest to being forgotten.
// Words heard today (an earlier episode, driving) are left for another day
// while enough others remain: a second episode repeated the first's words.
// `heardHere`: the words heard today on this device (services/heardToday);
// rows of kind "heard" written by 7.30.0 count too.
export const pickPodcastWords = (
  cards: Flashcard[],
  practice: PracticeAnswer[],
  minutes: PodcastMinutes,
  now: Date = new Date(),
  heardHere: Set<string> = new Set(),
  countOverride?: number,
): Flashcard[] => {
  const count = countOverride ?? wordsForMinutes(minutes);
  if (count <= 0) return [];
  const heard = new Set([...heardOn(practice, dayString(now)), ...heardHere]);
  const fresh = pickLessonCards(cards.filter(c => !heard.has(c.id)), practice, count, 4, now);
  if (fresh.length >= count || heard.size === 0) return fresh;
  const taken = new Set(fresh.map(c => c.id));
  const again = pickLessonCards(cards.filter(c => heard.has(c.id) && !taken.has(c.id)), practice, count - fresh.length, 4, now);
  return [...fresh, ...again];
};

// Picks the next best candidate from the same pool when the learner swaps out
// a word in the preview tray; wraps around previously skipped words only when
// no other candidate remains in the pool.
export const nextPodcastReplacement = (
  pool: Flashcard[],
  practice: PracticeAnswer[],
  currentIds: ReadonlySet<string>,
  skippedIds: ReadonlySet<string>,
  now: Date = new Date(),
  heardHere: Set<string> = new Set(),
): Flashcard | undefined => {
  const unseen = pool.filter(c => !currentIds.has(c.id) && !skippedIds.has(c.id));
  if (unseen.length > 0) {
    return pickPodcastWords(unseen, practice, 15, now, heardHere, 1)[0];
  }
  const anyOther = pool.filter(c => !currentIds.has(c.id));
  return anyOther.length > 0
    ? pickPodcastWords(anyOther, practice, 15, now, heardHere, 1)[0]
    : undefined;
};

interface PartPlan { title: string; share: number; brief: string }

// Each scenario is written in three parts, one AI request each: a single
// reply of 2,500 words came back short or cut off.
export const SCENARIO_PARTS: Record<PodcastScenario, PartPlan[]> = {
  story: [
    { title: 'The story', share: 0.45, brief: 'Tell one complete, engaging story in the narrator\'s voice that uses every target word naturally, each at least twice.' },
    { title: 'Word by word', share: 0.35, brief: 'Go through the target words one by one: say the word, explain it simply, recall the moment of the story where it appeared, and give two new everyday examples.' },
    { title: 'Remember and retell', share: 0.2, brief: 'Ask a recall question for every target word, then retell the story briefly using all the words again.' },
  ],
  dialogue: [
    { title: 'The conversation', share: 0.5, brief: 'Write a lively, natural conversation between host A and guest B about an everyday topic that uses every target word, each at least twice.' },
    { title: 'Talking about the words', share: 0.3, brief: 'A and B pick out each target word from their conversation and explain it to the listener in simple words, with a new example each.' },
    { title: 'Quiz each other', share: 0.2, brief: 'A and B quiz each other and the listener with one recall question per target word, then say goodbye.' },
  ],
  coach: [
    { title: 'Warm-up', share: 0.2, brief: 'A short, friendly scene that uses every target word once, to hear them in context first.' },
    { title: 'Word coaching', share: 0.6, brief: 'Coach each target word: a simple definition, two or three examples from daily life, common word partners (collocations), and one typical mistake to avoid.' },
    { title: 'Final recall', share: 0.2, brief: 'One recall question per target word, in a new order, then a short encouraging wrap-up.' },
  ],
  book: [
    { title: 'From your books', share: 0.5, brief: 'For each target word, read the learner\'s own book sentence given below, then explain in simple words what the sentence says and what the word means in it.' },
    { title: 'Word by word', share: 0.3, brief: 'Give each target word two new everyday examples and its common word partners.' },
    { title: 'Retell and recall', share: 0.2, brief: 'One recall question per target word, then a simple retelling that links the sentences together.' },
  ],
};

export interface PromptWord {
  word: string;
  partOfSpeech?: string;
  meaningFa: string; // to tell which sense is meant; never to be spoken
  bookSentence?: string;
}

// One part's request. English only, spoken style: everything in the script
// is read aloud by a text-to-speech voice in a car.
export const buildPodcastPartPrompt = (opts: {
  scenario: PodcastScenario;
  part: number;
  words: PromptWord[];
  minutes: PodcastMinutes;
  level?: string;
  before?: string; // what the earlier parts said, for continuity
}): string => {
  const plan = SCENARIO_PARTS[opts.scenario][opts.part];
  const target = Math.round(opts.minutes * SPOKEN_WORDS_PER_MINUTE * plan.share * 0.8);
  const speakers = opts.scenario === 'dialogue'
    ? 'Two speakers: A (the host) and B (the guest). Alternate naturally.'
    : 'One speaker: A (a warm, clear narrator and teacher).';
  return `You are writing part ${opts.part + 1} of 3 of an English-learning audio podcast episode that a Persian learner (level ${opts.level || 'B1-B2'}) will listen to while driving.
Part title: "${plan.title}". ${plan.brief}
${speakers}

Rules:
- Write ENTIRELY in English. Never write Persian or translations.
- Spoken style for a text-to-speech voice: short sentences, common words, no markdown, no lists, no emojis, no stage directions, no sound effects.
- Keep the target words in the forms given; explain any hard word you use.
- About ${target} words of speech in this part.
- When a target word is first introduced in this part, add a {"type":"word","word":"..."} item right after the sentence that introduces it, so the app can say it slowly.
- For a recall question, use {"type":"recall","speaker":"A","word":"...","question":"...","answer":"..."}: the app leaves a silence after the question for the listener to answer in their head.
${opts.before ? `\nWhat the earlier parts said (continue from it, do not repeat it):\n${opts.before}\n` : ''}
Target words (the Persian meaning only tells you which sense is meant):
${opts.words.map((w, i) => `${i + 1}. ${w.word}${w.partOfSpeech ? ` (${w.partOfSpeech})` : ''} — sense: ${w.meaningFa}${w.bookSentence ? `\n   The learner's book sentence: "${w.bookSentence}"` : ''}`).join('\n')}

Return ONLY one JSON object:
{
  ${opts.part === 0 ? '"title": "a short English title for the episode",\n  ' : ''}"segments": [
    {"type": "say", "speaker": "A", "text": "..."},
    {"type": "word", "word": "..."},
    {"type": "recall", "speaker": "A", "word": "...", "question": "...", "answer": "..."}
  ]
}`;
};

// Text a voice reads well: markdown and stray brackets out, spaces tidied.
const speakable = (text: unknown): string =>
  typeof text === 'string'
    ? text.replace(/[*_#`~>]+/g, '').replace(/\[[^\]]*\]|\([^)]*(?:music|sound|laugh)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim()
    : '';

// One part's reply as segments. A word the reply names that is not one of
// the episode's words is said as plain text; a reply with nothing to say is null.
export const parsePodcastPart = (
  raw: unknown,
  words: PodcastWord[],
  dialogue: boolean,
): { title?: string; segments: PodcastSegment[] } | null => {
  const reply = raw as { title?: unknown; segments?: unknown } | null;
  if (!reply || !Array.isArray(reply.segments)) return null;
  const byWord = new Map(words.map(w => [w.word.trim().toLowerCase(), w]));
  const speakerOf = (s: unknown): PodcastSpeaker => (dialogue && s === 'B' ? 'B' : 'A');
  const out: PodcastSegment[] = [];
  for (const item of reply.segments as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object') continue;
    const type = item.type;
    if (type === 'say') {
      const text = speakable(item.text);
      if (text) out.push({ kind: 'say', speaker: speakerOf(item.speaker), text });
    } else if (type === 'word') {
      const w = byWord.get(String(item.word || '').trim().toLowerCase());
      if (w) out.push({ kind: 'word', cardId: w.cardId });
    } else if (type === 'recall') {
      const question = speakable(item.question);
      const answer = speakable(item.answer);
      if (!question) continue;
      const speaker = speakerOf(item.speaker);
      out.push({ kind: 'say', speaker, text: question });
      out.push({ kind: 'pause', seconds: RECALL_PAUSE_SECONDS });
      if (answer) out.push({ kind: 'say', speaker, text: answer });
      const w = byWord.get(String(item.word || '').trim().toLowerCase());
      if (w) out.push({ kind: 'word', cardId: w.cardId });
    }
  }
  if (!out.some(s => s.kind === 'say')) return null;
  const title = speakable(reply.title);
  return { ...(title ? { title } : {}), segments: out };
};

// An episode from the cards alone, when no AI answers (no key, offline):
// each word with its book or example sentence, its definition if the card
// has one, and a recall pause. Shorter than asked, but it plays.
export const offlinePodcast = (
  cards: Flashcard[],
  places: Map<string, CardPlace[]> | undefined,
): PodcastSegment[] => {
  const segments: PodcastSegment[] = [{ kind: 'section', title: 'Word by word' }];
  segments.push({ kind: 'say', speaker: 'A', text: `Hello! Today we have ${cards.length} words. Listen, and try to remember each one.` });
  for (const card of cards) {
    const sentence = places?.get(card.id)?.find(p => p.sentence?.trim())?.sentence?.trim()
      || card.sourceSentence?.trim() || card.exampleSentenceTarget?.find(s => s.trim())?.trim();
    segments.push({ kind: 'say', speaker: 'A', text: `The next word is: ${card.front.trim()}.` });
    segments.push({ kind: 'word', cardId: card.id });
    const definition = card.definition?.find(d => d.trim())?.trim();
    if (definition) segments.push({ kind: 'say', speaker: 'A', text: `It means: ${definition}` });
    if (sentence) segments.push({ kind: 'say', speaker: 'A', text: `You met it in this sentence: ${sentence}` });
  }
  segments.push({ kind: 'section', title: 'Remember' });
  for (const card of cards) {
    segments.push({ kind: 'say', speaker: 'A', text: `Do you remember the word ${card.front.trim()}?` });
    segments.push({ kind: 'pause', seconds: RECALL_PAUSE_SECONDS });
    segments.push({ kind: 'word', cardId: card.id });
  }
  segments.push({ kind: 'say', speaker: 'A', text: 'That is all for today. Well done!' });
  return segments;
};

export type PodcastGenerate = (prompt: string) => Promise<string>;

// Writes a whole episode: the three parts in turn, each told what the
// earlier ones said. A part the AI fails is left out; when none comes back
// the episode is made from the cards alone.
export const generatePodcastEpisode = async (opts: {
  scenario: PodcastScenario;
  minutes: PodcastMinutes;
  cards: Flashcard[];
  places?: Map<string, CardPlace[]>;
  level?: string;
  generate: PodcastGenerate;
  id: string;
  now?: Date;
  onPart?: (done: number, total: number) => void;
  onFail?: (error: unknown) => void; // a part the AI did not write, and why
}): Promise<PodcastEpisode | null> => {
  const cards = opts.cards.filter(c => c.front.trim() && c.back.trim());
  if (cards.length === 0) return null;
  const words: PodcastWord[] = cards.map(c => ({ cardId: c.id, word: c.front.trim(), meaningFa: c.back.trim() }));
  const promptWords: PromptWord[] = cards.map(c => ({
    word: c.front.trim(),
    ...(c.partOfSpeech ? { partOfSpeech: c.partOfSpeech } : {}),
    meaningFa: c.back.trim(),
    ...(() => {
      const s = opts.places?.get(c.id)?.find(p => p.sentence?.trim())?.sentence?.trim() || c.sourceSentence?.trim();
      return s ? { bookSentence: s } : {};
    })(),
  }));
  const plans = SCENARIO_PARTS[opts.scenario];
  const segments: PodcastSegment[] = [];
  let title = '';
  let before = '';
  for (let part = 0; part < plans.length; part++) {
    opts.onPart?.(part, plans.length);
    try {
      const prompt = buildPodcastPartPrompt({ scenario: opts.scenario, part, words: promptWords, minutes: opts.minutes, level: opts.level, before });
      const parsed = parsePodcastPart(parseJsonFromAiResponse(await opts.generate(prompt)), words, opts.scenario === 'dialogue');
      if (!parsed) continue;
      if (part === 0 && parsed.title) title = parsed.title;
      segments.push({ kind: 'section', title: plans[part].title }, ...parsed.segments);
      const said = parsed.segments.filter(s => s.kind === 'say').map(s => (s as { text: string }).text).join(' ');
      before = `${before} ${said}`.trim().slice(-1500);
    } catch (error) {
      // This part is left out; the next may still come.
      opts.onFail?.(error);
    }
  }
  opts.onPart?.(plans.length, plans.length);
  const byAi = segments.some(s => s.kind === 'say');
  const nowIso = (opts.now ?? new Date()).toISOString();
  return {
    id: opts.id,
    title: title || `${PODCAST_SCENARIOS.find(s => s.id === opts.scenario)!.titleFa} · ${words.slice(0, 3).map(w => w.word).join(', ')}`,
    scenario: opts.scenario,
    minutes: opts.minutes,
    words,
    segments: byAi ? segments : offlinePodcast(cards, opts.places),
    byAi,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

// An episode made without the AI from the same words as one already in the
// list takes its place: each try while the AI was down used to leave one more
// copy.
export const sameOfflineEpisode = (list: PodcastEpisode[], made: PodcastEpisode): PodcastEpisode | undefined => {
  if (made.byAi) return undefined;
  const key = (e: PodcastEpisode) => (e.words || []).map(w => w.cardId).sort().join(',');
  return list.find(e => !e.isDeleted && !e.byAi && key(e) === key(made));
};

// --- Playback -----------------------------------------------------------------

// The guest's Gemini voice: one that sounds unlike the host's, so the two
// speakers of a dialogue are told apart by ear.
export const guestVoice = (hostVoice: string): string => (hostVoice === 'Puck' ? 'Kore' : 'Puck');

export interface PodcastStep {
  section: number; // index of the section it belongs to
  kind: 'speak' | 'pause';
  text?: string;
  lang?: 'en-US' | 'fa-IR';
  speaker?: PodcastSpeaker;
  slow?: boolean;
  ms?: number;
  cardId?: string; // the word this step is about (for «نشان»)
}

// A long paragraph is read in pieces of whole sentences: an AI voice starts
// sooner, and a piece played once is kept and played from the device after.
export const MAX_PIECE_WORDS = 60;
export const splitSpeech = (text: string, maxWords = MAX_PIECE_WORDS): string[] => {
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) || [];
  const pieces: string[] = [];
  let current: string[] = [];
  let count = 0;
  for (const sentence of sentences) {
    const n = sentence.split(/\s+/).length;
    if (count > 0 && count + n > maxWords) {
      pieces.push(current.join(' '));
      current = [];
      count = 0;
    }
    current.push(sentence);
    count += n;
  }
  if (current.length) pieces.push(current.join(' '));
  return pieces;
};

// What the player says and waits for, in order. With `persian`, every word
// is followed by its Persian meaning (the card's own, not the AI's).
export const podcastSteps = (episode: PodcastEpisode, opts: { persian: boolean }): PodcastStep[] => {
  const byId = new Map(episode.words.map(w => [w.cardId, w]));
  const steps: PodcastStep[] = [];
  let section = 0;
  let seenSection = false;
  for (const seg of episode.segments) {
    if (seg.kind === 'section') {
      if (seenSection) section++;
      seenSection = true;
      continue;
    }
    if (seg.kind === 'say') {
      for (const text of splitSpeech(seg.text)) steps.push({ section, kind: 'speak', text, lang: 'en-US', speaker: seg.speaker });
    } else if (seg.kind === 'pause') {
      steps.push({ section, kind: 'pause', ms: seg.seconds * 1000 });
    } else {
      const w = byId.get(seg.cardId);
      if (!w) continue;
      steps.push({ section, kind: 'speak', text: w.word, lang: 'en-US', speaker: 'A', slow: true, cardId: w.cardId });
      if (opts.persian && w.meaningFa) {
        steps.push({ section, kind: 'pause', ms: 500, cardId: w.cardId });
        steps.push({ section, kind: 'speak', text: w.meaningFa, lang: 'fa-IR', speaker: 'A', cardId: w.cardId });
      }
    }
  }
  return steps;
};

// About how long the steps take, in minutes.
export const estimatedMinutes = (steps: PodcastStep[]): number => {
  let seconds = 0;
  for (const s of steps) {
    if (s.kind === 'pause') seconds += (s.ms || 0) / 1000;
    else seconds += Math.max(1, (s.text || '').split(/\s+/).length) * (60 / SPOKEN_WORDS_PER_MINUTE) * (s.slow ? 2 : 1) + 0.3;
  }
  return Math.round(seconds / 60);
};

// The first step of the section before or after `step`'s own (for «قبلی»
// at the very start of a section, the section before).
export const sectionStart = (steps: PodcastStep[], step: number, direction: -1 | 1): number => {
  if (steps.length === 0) return 0;
  const current = steps[Math.min(step, steps.length - 1)].section;
  const startOf = (section: number) => steps.findIndex(s => s.section === section);
  if (direction === 1) {
    const next = steps.findIndex(s => s.section > current);
    return next === -1 ? steps.length : next;
  }
  const own = startOf(current);
  if (step > own) return own;
  const previous = steps.slice(0, own).at(-1)?.section;
  return previous === undefined ? 0 : startOf(previous);
};

// --- Time ---------------------------------------------------------------------

// How long each step takes, in ms. With the episode's sound made into one
// file the real lengths are known (services/podcastAudio); before that, and
// with the device's voice, they are estimated from the words and the speed.
export const estimatedDurations = (steps: PodcastStep[], rate = 1): number[] =>
  steps.map(s => s.kind === 'pause'
    ? s.ms || 0
    : Math.round((Math.max(1, (s.text || '').split(/\s+/).length) * (60_000 / SPOKEN_WORDS_PER_MINUTE) * (s.slow ? 2 : 1)) / rate) + 300);

export interface Timeline { starts: number[]; total: number }
export const timelineOf = (durations: number[]): Timeline => {
  const starts: number[] = [];
  let at = 0;
  for (const d of durations) { starts.push(at); at += d; }
  return { starts, total: at };
};

// The step playing at `ms`, and how far into it.
export const stepAtTime = (timeline: Timeline, ms: number): { step: number; offset: number } => {
  const { starts, total } = timeline;
  if (starts.length === 0) return { step: 0, offset: 0 };
  const t = Math.max(0, Math.min(ms, Math.max(0, total - 1)));
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= t) lo = mid; else hi = mid - 1;
  }
  return { step: lo, offset: t - starts[lo] };
};

// "۳:۰۵" for a time in ms.
export const clockOf = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// The transcript: each section with its lines, a line being the steps of one
// spoken segment (a paragraph, a word with its meaning, a silence), so a
// tap on a line goes to where it starts.
export interface TranscriptLine { step: number; kind: 'say' | 'word' | 'pause'; speaker?: PodcastSpeaker; text: string; meaningFa?: string }
export interface TranscriptSection { title: string; lines: TranscriptLine[] }
export const transcriptOf = (episode: PodcastEpisode, steps: PodcastStep[]): TranscriptSection[] => {
  const sections: TranscriptSection[] = [];
  const byId = new Map(episode.words.map(w => [w.cardId, w]));
  let step = 0;
  let current: TranscriptSection | null = null;
  const section = () => (current ||= (sections.push({ title: '', lines: [] }), sections[sections.length - 1]));
  for (const seg of episode.segments) {
    if (seg.kind === 'section') {
      current = { title: seg.title, lines: [] };
      sections.push(current);
      continue;
    }
    if (seg.kind === 'say') {
      const pieces = splitSpeech(seg.text).length;
      if (pieces === 0) continue;
      section().lines.push({ step, kind: 'say', speaker: seg.speaker, text: seg.text });
      step += pieces;
    } else if (seg.kind === 'pause') {
      section().lines.push({ step, kind: 'pause', text: '' });
      step += 1;
    } else {
      const w = byId.get(seg.cardId);
      if (!w) continue;
      const withMeaning = steps[step + 1]?.cardId === w.cardId;
      section().lines.push({ step, kind: 'word', text: w.word, ...(withMeaning ? { meaningFa: w.meaningFa } : {}) });
      step += withMeaning ? 3 : 1;
    }
  }
  return sections.filter(s => s.lines.length > 0);
};
