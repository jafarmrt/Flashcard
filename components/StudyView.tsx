import { styleText } from '../services/cardStyle';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { COUNTABILITY_LABEL, posLabel } from '../services/cardFields';
import { examplesOf, type Example } from '../services/examples';
import { irregularForms } from '../services/irregularForms';
import { KIND_LABEL } from '../services/cardKinds';
import { Flashcard } from '../types';
import type { SessionSummary, StudyMode } from '../hooks/useAppLogic';
import { answerCard, isNewCard, previewIntervals, PerformanceRating, RELEARN_STEP_MINUTES } from '../services/srsService';
import { comeBackAt } from '../services/dailyQueue';
import { meaningMatches } from '../services/stringSimilarity';
import { masteryStage, stageChanges, STAGE_NAMES } from '../services/masteryService';
import { db } from '../services/localDBService';
import { fetchAudioData } from '../services/dictionaryService';
import { isSpeechSupported, speakText } from '../services/ttsService';
import { dayString } from '../services/calendar';
import { CardPlace, originText } from '../services/library';
import type { AiRequestOptions } from '../services/geminiService';
import { meetingsOf } from '../services/meetings';
import { fa, Icon, Kbd, StageDots } from './common/ui';
import { GrammarPractice } from './GrammarPractice';
import { blankOf, checkCloze, clozeFor, type ClozeResult } from '../services/cloze';
import { withEditedContent } from '../services/cardRefresh';
import { reschedule, withNewerSchedule } from '../services/cardSchedule';
import { applyLeechHelp, LeechHelp, leechHelpFor, needsLeechHelp } from '../services/cardExtras';
import { cardForTerm, indexCards, type CardIndex } from '../services/cardLookup';
import { WORD_TOKEN } from '../services/lemma';

const MODE_NAMES: Record<StudyMode, string> = { auto: 'خودکار', flip: 'برگرداندن', reverse: 'فارسی به انگلیسی', type: 'نوشتنی', cloze: 'جای خالی' };
const MODES: StudyMode[] = ['auto', 'flip', 'reverse', 'cloze', 'type'];
// A phone or a tablet: typing every answer is slow there.
const TOUCH = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

const RATINGS: { rating: PerformanceRating; label: string; key: string; className: string }[] = [
  { rating: 'AGAIN', label: 'دوباره', key: '1', className: 'bg-red-100 text-red-900 hover:bg-red-200 dark:bg-red-900/50 dark:text-red-100' },
  { rating: 'HARD', label: 'سخت', key: '2', className: 'bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-900/50 dark:text-amber-100' },
  { rating: 'GOOD', label: 'خوب', key: '3', className: 'bg-sky-100 text-sky-900 hover:bg-sky-200 dark:bg-sky-900/50 dark:text-sky-100' },
  { rating: 'EASY', label: 'آسان', key: '4', className: 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-100' },
];

// "1 روز", "3 ماه": when the card comes back for each answer ("Again": in
// a few minutes, today).
const intervalLabel = (days: number): string => {
  if (days <= 0) return `${fa(RELEARN_STEP_MINUTES)} دقیقه`;
  if (days < 30) return `${fa(days)} روز`;
  if (days < 365) return `${fa(Math.round(days / 30))} ماه`;
  return `${fa(Math.round((days / 365) * 10) / 10)} سال`;
};

interface StudyViewProps {
  cards: Flashcard[];
  initialMode: StudyMode;
  onExit: (updatedCards: Flashcard[], summary: SessionSummary, next?: 'home' | 'more') => void;
  places?: Map<string, CardPlace[]>; // where each card was met while reading
  sourceId?: string | null; // a review of one book: its sentences come first
  aiOptions?: AiRequestOptions; // checks sentences written for grammar cards
  onEditCard?: (card: Flashcard, onDone: (saved: Flashcard | null) => void) => void; // the card form over the session
  onSaveCard?: (card: Flashcard) => Promise<Flashcard>; // a changed card's content (a stubborn card's new memory aid)
  allCards?: Flashcard[]; // every card, so a word of a sentence that has its own card shows its meaning
  onQuizHard?: (cardIds: string[]) => void; // starts a four-choice quiz of the review's missed words
  // Told of each rating once it is saved (`first`: the card's first answer
  // in this session) and of each undone one: a timed lesson keeps them, so
  // a resumed lesson does not ask a card again.
  onRated?: (cardId: string, rating: PerformanceRating, first: boolean) => void;
  onUndone?: (cardId: string, first: boolean) => void;
  // Inside a lesson the end screen has one button, with this label, and no
  // «۱۰ کارت دیگر» (the lesson decides what comes next).
  finishLabel?: string;
  aboveTabs?: boolean; // the app's tabs show under it (a lesson): the rating buttons stay above them
  logSource?: 'review' | 'lesson'; // what its study logs say they came from
}

// Reads a word, phrase or sentence aloud with the browser's speech synthesis.
const SpeakButton: React.FC<{ text: string; size?: number }> = ({ text, size = 16 }) => {
  if (!isSpeechSupported() || !text.trim()) return null;
  return (
    <button type="button" onClick={e => { e.stopPropagation(); speakText(text, { rate: 0.95 }); }} aria-label={`گوش دادن: ${text}`}
      className="shrink-0 p-1 rounded-full text-slate-400 hover:text-brand-500 hover:bg-brand-50 dark:hover:bg-slate-700">
      <Icon.Speaker size={size} />
    </button>
  );
};

const asList = (v: string[] | string | undefined): string[] => (Array.isArray(v) ? v : v ? [String(v)] : []);

// The other cards, for the words of a card's sentences.
interface Linked { index: CardIndex; currentId: string }
const LinkedContext = React.createContext<Linked | null>(null);
const SPLIT_WORDS = new RegExp(`(${WORD_TOKEN.source})`, 'u');

// A sentence whose words that have a card of their own can be tapped to see
// that card's meaning, as in the reader. The card under review is left out,
// so its answer is not given away.
const LinkedText: React.FC<{ text: string }> = ({ text }) => {
  const linked = React.useContext(LinkedContext);
  const [open, setOpen] = useState<Flashcard | null>(null);
  const parts = useMemo(() => text.split(SPLIT_WORDS).map((part, i) => {
    const card = i % 2 === 1 && linked ? cardForTerm(linked.index, part) : undefined;
    return { part, card: card && card.id !== linked?.currentId ? card : undefined, own: !!card && card.id === linked?.currentId };
  }), [text, linked]);
  if (!linked || !parts.some(p => p.card || p.own)) return <>{text}</>;
  // A button may end a line, so the punctuation after it ("house.") is kept
  // with it, or the full stop would start the next line alone.
  const glued = (i: number) => (parts[i - 1]?.card ? /^\S*/.exec(parts[i].part)![0] : '');
  return (
    <>
      {parts.map(({ part, card, own }, i) => own ? (
        // The word under review stands out in its sentence.
        <strong key={i} className="font-bold not-italic text-ink dark:text-white">{part}</strong>
      ) : card ? (
        <span key={i} className="whitespace-nowrap">
          <button type="button" onClick={e => { e.stopPropagation(); setOpen(o => (o?.id === card.id ? null : card)); }}
            aria-expanded={open?.id === card.id} title="معنی از کارت خودت"
            className="inline underline decoration-dotted decoration-brand-400 underline-offset-4 hover:bg-brand-50 dark:hover:bg-slate-700 rounded">{part}</button>
          {i + 1 < parts.length && glued(i + 1)}
        </span>
      ) : <React.Fragment key={i}>{part.slice(glued(i).length)}</React.Fragment>)}
      {open && (
        <span dir="rtl" role="status" className="block mt-1 not-italic text-sm rounded-xl bg-brand-50 dark:bg-brand-900/40 text-ink dark:text-slate-100 px-3 py-1.5">
          <bdi dir="ltr" className="font-en font-bold">{open.front}</bdi>: {open.back}
        </span>
      )}
    </>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-4 flex flex-col gap-2 min-w-0">
    <p dir="rtl" className="text-xs text-ink-muted dark:text-slate-400">{title}</p>
    {children}
  </div>
);

const MAX_PLACES = 3;

// The books and articles a card's term was met in, with the sentences.
const Places: React.FC<{ places: CardPlace[] }> = ({ places }) => {
  const sourceCount = new Set(places.map(p => p.sourceId)).size;
  const meetings = meetingsOf(places);
  return (
    <Section title={sourceCount > 1 ? `دیده‌شده در ${fa(sourceCount)} کتاب و متن` : 'دیده‌شده در'}>
      {meetings.total > 0 && (
        <p dir="rtl" className="text-sm text-ink dark:text-slate-200">
          در {fa(meetings.total)} بخش به آن رسیدی{meetings.unaided > 0 && <>، {fa(meetings.unaided)} بار بدون نگاه به معنی</>}.
        </p>
      )}
      <ul className="flex flex-col gap-2.5">
        {places.slice(0, MAX_PLACES).map((p, i) => (
          <li key={i} className="flex flex-col gap-0.5 min-w-0">
            <p dir="rtl" className="text-xs font-bold text-ink dark:text-slate-200 truncate">
              <bdi dir="auto" className="font-en">{p.sourceTitle}</bdi>
              {p.chapterTitle && <> · <bdi dir="auto" className="font-en font-normal">{p.chapterTitle}</bdi></>}
            </p>
            {p.sentence && (
              <p dir="ltr" className="flex items-start gap-1 text-[15px] leading-7 text-slate-700 dark:text-slate-200">
                <span className="flex-1"><LinkedText text={p.sentence} /></span><SpeakButton text={p.sentence} />
              </p>
            )}
            {p.recent && (
              <p dir="ltr" className="flex items-start gap-1 text-[15px] leading-7 text-slate-700 dark:text-slate-200">
                <span className="flex-1"><LinkedText text={p.recent} /></span><SpeakButton text={p.recent} />
              </p>
            )}
          </li>
        ))}
      </ul>
      {places.length > MAX_PLACES && <p dir="rtl" className="text-xs text-ink-muted dark:text-slate-400">و {fa(places.length - MAX_PLACES)} جای دیگر</p>}
    </Section>
  );
};

// The irregular forms of the card's word, in one line.
const Forms: React.FC<{ card: Flashcard }> = ({ card }) => {
  const forms = irregularForms(card);
  if (!forms) return null;
  const list: [string, string][] = forms.of === 'verb' ? [['گذشته', forms.past], ['اسم مفعول', forms.participle]]
    : forms.of === 'noun' ? [['جمع', forms.plural]]
    : [['تفضیلی', forms.comparative], ['عالی', forms.superlative]];
  return (
    <p dir="rtl" className="-mt-1 flex flex-wrap items-center justify-center gap-x-3 text-sm text-ink-muted dark:text-slate-400">
      {list.map(([name, form]) => <span key={name}>{name}: <bdi dir="ltr" className="font-en font-medium text-ink dark:text-slate-100">{form}</bdi></span>)}
    </p>
  );
};

// An example with its translation behind a tap: read the English first.
const ExampleLine: React.FC<{ example: Example }> = ({ example }) => {
  const [open, setOpen] = useState(false);
  return (
    <li className="flex flex-col">
      <span className="flex items-start gap-1"><span className="flex-1 italic"><LinkedText text={example.text} /></span><SpeakButton text={example.text} size={14} /></span>
      {example.meaning && (open
        ? <span dir="rtl" className="text-ink-muted dark:text-slate-400">{example.meaning}</span>
        : <button type="button" dir="rtl" onClick={() => setOpen(true)} className="self-end min-h-[36px] px-2 text-xs font-bold text-brand-700 dark:text-brand-300">ترجمه</button>)}
    </li>
  );
};

// The answer side: meaning, sentences, expressions and notes.
const CardAnswer: React.FC<{ card: Flashcard; places?: CardPlace[] }> = ({ card, places = [] }) => {
  const definitions = asList(card.definition);
  const examples = examplesOf(card);
  const sentenceInPlaces = !!card.sourceSentence && places.some(p => p.sentence?.trim() === card.sourceSentence!.trim());
  const madeBy = originText(card.origin);
  return (
    <div className="flex flex-col gap-4 animate-reveal">
      <div className="h-px bg-slate-200 dark:bg-slate-700" />
      <p dir="rtl" className="text-2xl md:text-3xl font-extrabold text-center text-ink dark:text-white break-words">{card.back}</p>
      <Forms card={card} />
      {styleText(card) && <p dir="rtl" className="-mt-2 text-sm text-center text-ink-muted dark:text-slate-400">{styleText(card)}</p>}
      {card.commonMistake && (
        <div dir="rtl" role="note" className="flex items-start gap-2 rounded-2xl bg-amber-50 dark:bg-amber-900/30 text-amber-950 dark:text-amber-100 p-4 text-sm leading-7">
          <span aria-hidden="true" className="shrink-0 font-extrabold">!</span>
          <p className="min-w-0"><span className="font-bold">اشتباه رایج: </span>{card.commonMistake}</p>
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {places.length > 0 && <Places places={places} />}
        {card.sourceSentence && !sentenceInPlaces && (
          <Section title="در متن خودت">
            <p dir="ltr" className="flex items-start gap-1 text-[15px] leading-7 text-slate-700 dark:text-slate-200">
              <span className="flex-1"><LinkedText text={card.sourceSentence} /></span><SpeakButton text={card.sourceSentence} />
            </p>
          </Section>
        )}
        {(!!card.usage?.length || card.countability) && (
          <Section title="الگوی کاربرد">
            {!!card.usage?.length && (
              <ul dir="ltr" className="flex flex-col gap-1">
                {card.usage.map((u, i) => <li key={i} className="font-en text-sm font-medium text-slate-800 dark:text-slate-100">{u}</li>)}
              </ul>
            )}
            {card.countability && <p dir="rtl" className="text-sm text-ink-muted dark:text-slate-400">{COUNTABILITY_LABEL[card.countability]}</p>}
          </Section>
        )}
        {card.collocations && card.collocations.length > 0 && (
          <Section title="ترکیب‌های رایج">
            <ul dir="ltr" className="flex flex-col gap-1">
              {card.collocations.map((c, i) => (
                <li key={i} className="flex items-center gap-1.5 text-sm">
                  <SpeakButton text={c.phrase} size={14} />
                  <span className="font-medium text-slate-800 dark:text-slate-100">{c.phrase}</span>
                  {c.meaning && <span dir="rtl" className="text-ink-muted dark:text-slate-400">{c.meaning}</span>}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {card.synonyms && card.synonyms.length > 0 && (
          <Section title="هم‌معنی‌ها و فرقشان">
            <ul dir="ltr" className="flex flex-col gap-1">
              {card.synonyms.map((syn, i) => (
                <li key={i} className="flex items-start flex-wrap gap-x-1.5 text-sm">
                  <SpeakButton text={syn.word} size={14} />
                  <span className="font-medium text-slate-800 dark:text-slate-100 pt-0.5">{syn.word}</span>
                  {syn.note && <span dir="rtl" className="text-ink-muted dark:text-slate-400 pt-0.5">{syn.note}</span>}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {((card.wordFamily && card.wordFamily.length > 0) || card.wordRoot) && (
          <Section title="خانوادهٔ واژه">
            {card.wordFamily && card.wordFamily.length > 0 && (
              <ul dir="ltr" className="flex flex-col gap-1">
                {card.wordFamily.map((m, i) => (
                  <li key={i} className="flex items-center flex-wrap gap-x-1.5 text-sm">
                    <SpeakButton text={m.word} size={14} />
                    <span className="font-medium text-slate-800 dark:text-slate-100">{m.word}</span>
                    {m.partOfSpeech && <bdi className="text-xs text-ink-muted dark:text-slate-400">{posLabel(m.partOfSpeech)}</bdi>}
                    {m.meaning && <span dir="rtl" className="text-ink-muted dark:text-slate-400">{m.meaning}</span>}
                  </li>
                ))}
              </ul>
            )}
            {card.wordRoot && <p dir="rtl" className="text-sm text-slate-700 dark:text-slate-200">{card.wordRoot}</p>}
          </Section>
        )}
        {card.reference && (
          <Section title="ارجاع">
            <p dir="rtl" className="text-sm leading-7 text-slate-700 dark:text-slate-200 whitespace-pre-line">{card.reference}</p>
          </Section>
        )}
        {definitions.length > 0 && (
          <Section title="تعریف">
            <ol dir="ltr" className="list-decimal list-inside text-sm flex flex-col gap-1 text-slate-700 dark:text-slate-200">
              {definitions.map((d, i) => <li key={i}>{d}</li>)}
            </ol>
          </Section>
        )}
        {examples.length > 0 && (
          <Section title="مثال">
            <ul dir="ltr" className="flex flex-col gap-1 text-sm text-slate-700 dark:text-slate-200">
              {examples.map((ex, i) => <ExampleLine key={`${card.id}-${i}`} example={ex} />)}
            </ul>
          </Section>
        )}
        {card.notes && (
          <Section title="یادداشت">
            <p dir="auto" className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line">{card.notes}</p>
          </Section>
        )}
      </div>
      {madeBy && <p dir="rtl" className="text-xs text-center text-ink-muted dark:text-slate-400">سازنده: <bdi dir="auto">{madeBy}</bdi></p>}
    </div>
  );
};

// A card forgotten again and again: a new way to remember it, made on
// request and kept only if the user wants it.
const LeechPanel: React.FC<{ card: Flashcard; aiOptions?: AiRequestOptions; onDone: (help: LeechHelp | null) => Promise<void> }> = ({ card, aiOptions, onDone }) => {
  const [state, setState] = useState<'ask' | 'busy' | 'shown' | 'saving'>('ask');
  const [help, setHelp] = useState<LeechHelp | null>(null);
  const [error, setError] = useState('');
  const make = async () => {
    setState('busy');
    setError('');
    try {
      setHelp(await leechHelpFor(card, aiOptions));
      setState('shown');
    } catch (e) {
      console.error('Making a fresh memory aid failed:', e);
      setError('هوش مصنوعی جواب نداد. بعداً دوباره امتحان کن.');
      setState('ask');
    }
  };
  const finish = async (keep: boolean) => {
    const before = state;
    setState('saving');
    try {
      await onDone(keep ? help : null);
    } catch {
      setError('ذخیره نشد. دوباره امتحان کن.');
      setState(before);
    }
  };
  const button = 'min-h-[44px] px-4 rounded-xl text-sm font-bold';
  return (
    <section dir="rtl" aria-label="واژهٔ دیرگیر" className="rounded-2xl border-2 border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 p-4 flex flex-col gap-3">
      <p className="text-sm text-ink dark:text-slate-100">
        <span className="font-bold">واژهٔ دیرگیر: </span>
        این واژه را {fa(card.lapses || 0)} بار فراموش کرده‌ای. شاید یادیار فعلی برایش کافی نیست.
      </p>
      {state === 'shown' || (state === 'saving' && help) ? (
        <div className="flex flex-col gap-2 rounded-xl bg-white dark:bg-slate-800 p-3 text-sm leading-7">
          {help!.why && <p className="text-ink-muted dark:text-slate-400">{help!.why}</p>}
          {help!.mnemonic && <p className="font-medium text-ink dark:text-white">{help!.mnemonic}</p>}
          {help!.example && (
            <p dir="ltr" className="flex items-start gap-1 italic text-slate-700 dark:text-slate-200"><span className="flex-1">{help!.example}</span><SpeakButton text={help!.example} size={14} /></p>
          )}
          {help!.exampleMeaning && <p className="text-ink-muted dark:text-slate-400">{help!.exampleMeaning}</p>}
        </div>
      ) : null}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap gap-2 justify-end">
        {state === 'shown' || (state === 'saving' && help) ? (
          <>
            <button type="button" disabled={state === 'saving'} onClick={() => finish(false)} className={`${button} text-ink dark:text-slate-200 border border-slate-200 dark:border-slate-600 hover:bg-white dark:hover:bg-slate-700`}>نه، همان قبلی</button>
            <button type="button" disabled={state === 'saving'} onClick={() => finish(true)} className={`${button} text-white bg-brand-500 hover:bg-brand-600 disabled:opacity-50`}>گذاشتن در کارت</button>
          </>
        ) : (
          <>
            <button type="button" disabled={state !== 'ask'} onClick={() => finish(false)} className={`${button} text-ink dark:text-slate-200 border border-slate-200 dark:border-slate-600 hover:bg-white dark:hover:bg-slate-700`}>لازم نیست</button>
            <button type="button" disabled={state !== 'ask'} onClick={make} className={`${button} text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50`}>
              {state === 'busy' ? 'در حال ساختن…' : 'یادیار و مثال تازه بساز'}
            </button>
          </>
        )}
      </div>
    </section>
  );
};

interface Snapshot {
  queue: Flashcard[];
  index: number;
  updated: Map<string, Flashcard>;
  reviews: number;
  firstAnswers: Map<string, boolean>;
  confirmed: Set<string>;
  logId?: number;
  card?: Flashcard; // the card as it was before this answer
  moved?: boolean; // the answer changed its schedule
}

export const StudyView: React.FC<StudyViewProps> = ({ cards, initialMode, onExit, places, sourceId, aiOptions, onEditCard, onSaveCard, allCards, onQuizHard, onRated, onUndone, finishLabel, aboveTabs, logSource = 'review' }) => {
  const [queue, setQueue] = useState<Flashcard[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [updated, setUpdated] = useState<Map<string, Flashcard>>(new Map());
  const [done, setDone] = useState(false);
  const [mode, setMode] = useState<StudyMode>(initialMode);
  const [typed, setTyped] = useState('');
  const [answerState, setAnswerState] = useState<'correct' | 'incorrect' | null>(null);
  const [reviews, setReviews] = useState(0);
  const [firstAnswers, setFirstAnswers] = useState<Map<string, boolean>>(new Map());
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [audioBusy, setAudioBusy] = useState(false);
  const [suggested, setSuggested] = useState<PerformanceRating | undefined>(undefined);
  const [clozeResult, setClozeResult] = useState<ClozeResult | null>(null);
  const [editing, setEditing] = useState(false);
  const [saveError, setSaveError] = useState('');
  const startedAt = useRef(Date.now());
  const cardIndex = useMemo(() => indexCards(allCards || []), [allCards]);
  const busy = useRef(false);
  const confirmed = useRef(new Set<string>()); // new cards already asked a second time
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQueue(cards);
    setIndex(0);
    setRevealed(false);
    setDone(cards.length === 0);
    startedAt.current = Date.now();
  }, [cards]);

  const card = queue[index];
  const current = card ? updated.get(card.id) || card : undefined;
  // The gap sentence for this card: where it was met in books, else its own
  // sentence. A card without one is asked as in "type" mode.
  const cloze = useMemo(() => {
    if ((mode !== 'cloze' && mode !== 'auto') || !card || card.kind === 'grammar') return null;
    const met = places?.get(card.id) || [];
    const ordered = sourceId ? [...met.filter(p => p.sourceId === sourceId), ...met.filter(p => p.sourceId !== sourceId)] : met;
    // The newest sentence the word was met in comes first: the text is still
    // fresh in mind, and the same gap is not asked every time.
    return clozeFor(card, [...ordered.map(p => p.recent), ...ordered.map(p => p.sentence)]);
  }, [mode, card, places, sourceId]);
  // "Auto" asks each card by how well it is known: a new card is only
  // recognised (flip); once it is being learned the word itself has to come
  // back, in the book's sentence (cloze) or from its Persian meaning.
  const cardMode: StudyMode = !card ? 'flip'
    : mode === 'auto' ? (card.kind === 'grammar' || masteryStage(card) <= 1 ? 'flip' : cloze ? 'cloze' : 'reverse')
    : mode === 'cloze' && !cloze ? 'type' : mode;
  // In "auto" on a touch screen the gap is filled in the mind, then checked
  // against the answer: a keyboard opening for every card made a phone
  // review slow. («جای خالی» as a chosen mode is still written.)
  const thinkOnly = cardMode === 'reverse' || (cardMode === 'cloze' && mode === 'auto' && TOUCH);
  const intervals = useMemo(() => (current ? previewIntervals(current) : null), [current]);

  useEffect(() => {
    if ((cardMode === 'type' || cardMode === 'cloze') && !thinkOnly && !revealed) inputRef.current?.focus();
  }, [index, cardMode, revealed, thinkOnly]);

  const summary = (): SessionSummary => ({ reviews });
  const finish = (next: 'home' | 'more') => onExit(Array.from(updated.values()), summary(), next);
  const exitEarly = () => (reviews > 0 ? setDone(true) : onExit([], { reviews: 0 }, 'home'));

  const playAudio = useCallback(async () => {
    if (!card || audioBusy) return;
    if (!card.audioSrc) {
      speakText(card.front, { rate: 0.9 });
      return;
    }
    setAudioBusy(true);
    try {
      // Audio saved inside the card (data:/blob:) plays as is; links go through the server.
      const src = /^(data|blob):/.test(card.audioSrc) ? card.audioSrc : await fetchAudioData(card.audioSrc);
      const audio = new Audio(src);
      audio.onended = () => setAudioBusy(false);
      await audio.play();
    } catch (error) {
      console.error('Failed to play audio:', error);
      speakText(card.front, { rate: 0.9 });
      setAudioBusy(false);
    }
  }, [card, audioBusy]);

  const rate = async (rating: PerformanceRating) => {
    if (!card || !current || busy.current) return;
    busy.current = true;
    const snapshot: Snapshot = { queue, index, updated, reviews, firstAnswers, confirmed: new Set(confirmed.current) };

    let next = current;
    let before = current; // the card this answer went over, for undo
    // Saved at once, so closing the app mid-session keeps every answer. The
    // new schedule goes over the stored card, so content filled meanwhile stays.
    // A failed save (full disk, a closed database) leaves the card where it
    // is to be answered again; without the finally the lock stayed on and
    // every later answer was ignored.
    let logId: number;
    try {
      logId = await db.transaction('rw', db.studyHistory, db.flashcards, async () => {
        const stored = await db.flashcards.get(card.id);
        const base = stored ? withNewerSchedule(current, stored) : current;
        before = base;
        const answered = answerCard(base, rating);
        // An answer that keeps the schedule (a card not due yet) leaves the
        // card as it is: marking it changed would let this copy win over a
        // review or an edit made on another device.
        next = answered === base ? base : reschedule(base, answered, new Date().toISOString());
        if (answered !== base) await db.flashcards.put(stored ? reschedule(stored, answered, next.scheduledAt!) : next);
        return await db.studyHistory.add({ uid: crypto.randomUUID(), cardId: card.id, date: dayString(new Date()), rating, source: logSource as 'review' | 'lesson', at: new Date().toISOString() }) as number;
      });
    } catch (error) {
      console.error('Saving a review failed:', error);
      setSaveError('این جواب ذخیره نشد. دوباره امتیاز بده.');
      busy.current = false;
      return;
    }
    setSaveError('');

    setHistory(h => [...h.slice(-20), { ...snapshot, logId, card: before, moved: next !== before }]);
    setUpdated(prev => new Map(prev).set(next.id, next));
    setReviews(v => v + 1);
    if (!firstAnswers.has(card.id)) setFirstAnswers(prev => new Map(prev).set(card.id, rating !== 'AGAIN'));
    onRated?.(card.id, rating, !firstAnswers.has(card.id));

    // "Again" comes back later in the session; so does a new card answered
    // right the first time, once, to be sure it was learned and not just seen.
    let nextQueue = queue;
    const confirmNew = isNewCard(current) && (rating === 'GOOD' || rating === 'HARD') && !confirmed.current.has(card.id);
    if (rating === 'AGAIN' || confirmNew) {
      if (confirmNew) confirmed.current.add(card.id);
      nextQueue = [...queue];
      nextQueue.splice(comeBackAt(index, nextQueue.length), 0, next);
      setQueue(nextQueue);
    }
    setRevealed(false);
    setTyped('');
    setAnswerState(null);
    setSuggested(undefined);
    setClozeResult(null);
    if (index + 1 < nextQueue.length) setIndex(index + 1);
    else setDone(true);
    busy.current = false;
  };

  const undo = async () => {
    const last = history[history.length - 1];
    if (!last || busy.current) return;
    busy.current = true;
    try {
      await db.transaction('rw', db.studyHistory, db.flashcards, async () => {
        if (last.logId !== undefined) await db.studyHistory.delete(last.logId);
        if (last.card && last.moved) {
          const stored = await db.flashcards.get(last.card.id);
          await db.flashcards.put(reschedule(stored || last.card, last.card, new Date().toISOString()));
        }
      });
    } catch (error) {
      console.error('Undoing a review failed:', error);
      setSaveError('واگرد ذخیره نشد. دوباره امتحان کن.');
      return;
    } finally {
      busy.current = false;
    }
    setSaveError('');
    if (last.card) onUndone?.(last.card.id, !last.firstAnswers.has(last.card.id));
    confirmed.current = new Set(last.confirmed);
    setHistory(h => h.slice(0, -1));
    setQueue(last.queue);
    setIndex(last.index);
    setUpdated(last.updated);
    setReviews(last.reviews);
    setFirstAnswers(last.firstAnswers);
    setRevealed(true);
    setSuggested(undefined);
    setClozeResult(null);
    setDone(false);
  };

  const checkTyped = () => {
    if (!card) return;
    if (cardMode === 'cloze' && cloze) {
      const result = checkCloze(typed, cloze, card.front);
      setClozeResult(result);
      setAnswerState(result === 'correct' ? 'correct' : 'incorrect');
      setSuggested(result === 'correct' ? 'GOOD' : result === 'close' ? 'HARD' : 'AGAIN');
      setRevealed(true);
      return;
    }
    const ok = meaningMatches(typed, card.back); // any of the meanings, small typos allowed
    setAnswerState(ok ? 'correct' : 'incorrect');
    setRevealed(true);
  };

  // The card form opens over the session; what is saved shows at once and
  // the session goes on where it was.
  const editCard = () => {
    if (!current || !onEditCard || editing) return;
    setEditing(true);
    onEditCard(current, saved => {
      setEditing(false);
      if (saved) showSaved(saved);
    });
  };

  // A card's new content on every copy the session holds.
  const showSaved = (saved: Flashcard) => {
    const patch = (c: Flashcard) => withEditedContent(c, saved);
    const patchMap = (m: Map<string, Flashcard>) => new Map(Array.from(m, ([id, c]) => [id, patch(c)] as [string, Flashcard]));
    setQueue(q => q.map(patch));
    setUpdated(prev => (prev.has(saved.id) ? patchMap(prev) : prev));
    setHistory(h => h.map(snap => ({ ...snap, queue: snap.queue.map(patch), updated: patchMap(snap.updated), ...(snap.card ? { card: patch(snap.card) } : {}) })));
  };

  const finishLeech = async (help: LeechHelp | null) => {
    if (!current || !onSaveCard) return;
    showSaved(await onSaveCard(applyLeechHelp(current, help)));
  };

  const switchMode = (m: StudyMode) => { setMode(m); setRevealed(false); setAnswerState(null); setClozeResult(null); setSuggested(undefined); setTyped(''); };

  // Keyboard: Space/Enter shows the answer, 1-4 rate, P plays, Z undoes, Esc leaves.
  useEffect(() => {
    if (done) return;
    // Keys are matched by position (e.code), so they also work while the
    // Persian keyboard layout is on; Ctrl/Cmd/Alt combinations stay the browser's.
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (editing) return; // the card form is open over the session
      const typing = (e.target as HTMLElement).closest('input, textarea');
      if (e.key === 'Escape') { exitEarly(); return; }
      if (typing && !revealed) return;
      if (!revealed && (e.code === 'Space' || e.key === 'Enter') && (cardMode === 'flip' || thinkOnly)) { e.preventDefault(); setRevealed(true); return; }
      if (revealed) {
        const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code)?.[1];
        const r = RATINGS.find(x => x.key === digit);
        if (r) { e.preventDefault(); rate(r.rating); return; }
      }
      if (e.code === 'KeyP') { playAudio(); return; }
      if (e.code === 'KeyZ') { undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (done) {
    const correct = Array.from(firstAnswers.values()).filter(Boolean).length;
    const accuracy = firstAnswers.size > 0 ? Math.round((correct / firstAnswers.size) * 100) : 0;
    const minutes = Math.max(1, Math.round((Date.now() - startedAt.current) / 60000));
    const grown = stageChanges(cards, Array.from(updated.values()));
    // What was learned, and which words still need work and where they
    // came from.
    const hard = cards.filter(c => firstAnswers.get(c.id) === false).map(c => updated.get(c.id) || c);
    const placeOf = (c: Flashcard) => places?.get(c.id)?.[0];
    return (
      <div dir="rtl" className="font-fa max-w-xl mx-auto w-full my-4 md:my-10 bg-white dark:bg-slate-800 rounded-[28px] p-6 md:p-8 flex flex-col gap-5">
        <div className="flex flex-col items-center gap-1 text-center pt-1">
          <h2 className="text-2xl font-extrabold text-ink dark:text-white">مرور تمام شد</h2>
          <p className="text-ink-muted dark:text-slate-400">{fa(firstAnswers.size)} واژه، {fa(minutes)} دقیقه.</p>
        </div>
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl py-3"><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(reviews)}</p><p className="text-xs text-ink-muted dark:text-slate-400">پاسخ</p></div>
          <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl py-3"><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(accuracy)}٪</p><p className="text-xs text-ink-muted dark:text-slate-400">یادت بود، بار اول</p></div>
          <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl py-3"><p className="text-2xl font-extrabold text-ink dark:text-white">{fa(grown.length)}</p><p className="text-xs text-ink-muted dark:text-slate-400">واژه جلو رفت</p></div>
        </div>
        {grown.length > 0 && (
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 p-4 flex flex-col gap-2">
            <h3 className="font-bold text-ink dark:text-white">بهتر یادت مانده</h3>
            {grown.slice(0, 6).map(g => (
              <div key={g.card.id} className="flex justify-between items-center gap-3 text-sm">
                <span dir="ltr" className="font-read font-medium text-ink dark:text-white truncate">{g.card.front}</span>
                <span className="text-emerald-800 dark:text-emerald-200 whitespace-nowrap">{STAGE_NAMES[g.to]}</span>
              </div>
            ))}
          </div>
        )}
        {hard.length > 0 && (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-900/30 p-4 flex flex-col gap-2">
            <h3 className="font-bold text-ink dark:text-white">هنوز سخت</h3>
            <p className="text-xs text-ink-muted dark:text-slate-400">امروز دوباره می‌آیند؛ دیدنشان در کتاب هم کمک می‌کند.</p>
            {hard.slice(0, 8).map(c => {
              const p = placeOf(c);
              return (
                <div key={c.id} className="flex flex-col gap-0.5 text-sm">
                  <span className="flex justify-between gap-3"><span dir="ltr" className="font-read font-medium text-ink dark:text-white truncate">{c.front}</span><span className="text-ink-muted dark:text-slate-300 truncate">{c.back}</span></span>
                  {p && <span dir="auto" className="font-read text-xs text-ink-muted dark:text-slate-400 truncate">{p.sourceTitle}{p.chapterTitle ? ` · ${p.chapterTitle}` : ''}</span>}
                </div>
              );
            })}
            {onQuizHard && (allCards?.length || cards.length) >= 4 && hard.some(c => c.kind !== 'grammar') && (
              <button
                type="button"
                onClick={() => onQuizHard(hard.filter(c => c.kind !== 'grammar').map(c => c.id))}
                className="mt-1.5 self-start min-h-[44px] px-4 rounded-xl text-sm font-bold bg-amber-200/80 hover:bg-amber-200 text-amber-950 dark:bg-amber-800/60 dark:hover:bg-amber-800 dark:text-amber-50 transition-colors"
              >
                آزمون چهارگزینه‌ای از همین واژه‌ها
              </button>
            )}
          </div>
        )}
        <div className="flex flex-col gap-2 pt-1">
          {finishLabel ? (
            <button type="button" onClick={() => finish('home')} className="min-h-[52px] rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold">{finishLabel}</button>
          ) : (
            <>
              <button type="button" onClick={() => finish('more')} className="min-h-[52px] rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold">۱۰ کارت دیگر</button>
              <button type="button" onClick={() => finish('home')} className="min-h-[48px] rounded-2xl font-bold text-ink dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700">برگشت</button>
            </>
          )}
          {history.length > 0 && <button type="button" onClick={undo} className="text-sm text-ink-muted dark:text-slate-400 hover:underline">واگرد آخرین پاسخ</button>}
          {saveError && <p role="alert" className="text-center text-sm text-red-700 dark:text-red-300">{saveError}</p>}
        </div>
      </div>
    );
  }

  if (!card || !current || !intervals) {
    return <p dir="rtl" className="font-fa text-center py-20 text-ink-muted">در حال آماده‌سازی…</p>;
  }

  const stage = masteryStage(current);
  const linked: Linked = { index: cardIndex, currentId: card.id };
  const progress = Math.round((index / queue.length) * 100);

  return (
    <LinkedContext.Provider value={linked}>
    <div dir="rtl" className="font-fa flex flex-col min-h-[calc(100vh-2rem)] md:min-h-screen">
      <header className="flex items-center gap-2 md:gap-4 px-1 md:px-8 py-3 md:py-4 md:bg-white md:dark:bg-slate-900 md:border-b border-slate-200 dark:border-slate-800">
        <button type="button" onClick={exitEarly} aria-label="خروج از جلسه" className="flex items-center gap-1.5 min-h-[44px] min-w-[44px] px-2 rounded-xl text-ink-muted hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">
          <Icon.Close size={20} /><span className="hidden md:inline text-sm">خروج</span><Kbd>Esc</Kbd>
        </button>
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <div className="flex-1 h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden flex">
            <div className="bg-brand-500 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
          </div>
          <span className="text-sm text-ink-muted dark:text-slate-400 whitespace-nowrap">{fa(index + 1)} از {fa(queue.length)}</span>
        </div>
        <div role="group" aria-label="حالت مرور" className="hidden sm:flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          {MODES.map(m => (
            <button key={m} type="button" onClick={() => switchMode(m)} aria-pressed={mode === m}
              className={`min-h-[36px] px-3.5 rounded-lg text-sm ${mode === m ? 'bg-white dark:bg-slate-700 font-bold shadow-sm' : 'text-ink-muted dark:text-slate-400'}`}>
              {MODE_NAMES[m]}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 flex flex-wrap items-start justify-center gap-6 py-4 md:p-8">
        <section className="flex-[999_1_34rem] max-w-3xl min-w-0 bg-white dark:bg-slate-800 rounded-[28px] shadow-[0_10px_30px_rgba(23,26,51,0.08)] p-5 md:p-8 flex flex-col gap-5">
          <div className="flex justify-between items-center gap-2 text-xs text-ink-muted dark:text-slate-400">
            <span className="flex items-center gap-2"><StageDots stage={stage} />{STAGE_NAMES[stage]}</span>
            <span className="flex items-center gap-2">
              {card.kind && card.kind !== 'word' && <span>{KIND_LABEL[card.kind]}</span>}
              {revealed && onEditCard && (
                <button type="button" onClick={editCard} aria-label={`ویرایش کارت ${card.front}`} title="اگر اطلاعات کارت درست نیست، ویرایشش کن یا از منبع دیگری بپرس"
                  className="min-h-[36px] px-3 rounded-lg text-xs font-bold text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-slate-700">ویرایش کارت</button>
              )}
            </span>
          </div>

          {cardMode === 'cloze' && cloze && (
            <div className="flex flex-col items-center gap-3 text-center pt-2">
              <p dir="ltr" className="font-read text-xl md:text-2xl leading-relaxed text-ink dark:text-white max-w-2xl">
                {cloze.before}
                {revealed
                  ? <mark className={`rounded px-1 font-bold ${clozeResult === 'correct' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100' : clozeResult === null ? 'bg-brand-100 text-brand-900 dark:bg-brand-900/50 dark:text-brand-100' : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'}`}>{cloze.answer}</mark>
                  : <span aria-label="جای خالی" className="font-mono tracking-[0.2em] text-brand-600 dark:text-brand-300 border-b-2 border-brand-400 px-1">{blankOf(cloze.answer)}</span>}
                {cloze.after}
              </p>
              {!revealed && <p className="text-lg text-ink-muted dark:text-slate-300">{card.back}</p>}
              {!revealed && thinkOnly && <p className="text-sm text-ink-muted dark:text-slate-400">واژهٔ جاافتاده را به یاد بیاور، بعد پاسخ را ببین.</p>}
            </div>
          )}

          {cardMode === 'reverse' && !revealed && (
            <div className="flex flex-col items-center gap-3 text-center pt-2">
              <p className="text-3xl md:text-4xl font-bold text-ink dark:text-white">{card.back}</p>
              {posLabel(card.partOfSpeech) && <p className="text-ink-muted dark:text-slate-400">{posLabel(card.partOfSpeech)}</p>}
              <p className="text-sm text-ink-muted dark:text-slate-400">واژهٔ انگلیسی‌اش را به یاد بیاور (بلند بگو یا در ذهن)، بعد پاسخ را ببین.</p>
            </div>
          )}

          <div dir="ltr" className={`flex flex-col items-center gap-2 text-center pt-2 ${(cardMode === 'cloze' || cardMode === 'reverse') && !revealed ? 'hidden' : ''}`}>
            <h2 className="font-read font-bold text-4xl md:text-6xl tracking-tight text-ink dark:text-white break-words max-w-full">{card.front}</h2>
            <div className="flex items-center gap-3 text-ink-muted dark:text-slate-400">
              {card.pronunciation && <span>{card.pronunciation}</span>}
              {posLabel(card.partOfSpeech) && <bdi>{posLabel(card.partOfSpeech)}</bdi>}
              {card.kind !== 'grammar' && (card.audioSrc || isSpeechSupported()) && (
                <button type="button" onClick={playAudio} disabled={audioBusy} aria-label="پخش تلفظ"
                  className="w-11 h-11 rounded-full bg-brand-100 text-brand-500 dark:bg-brand-900/60 dark:text-brand-200 flex items-center justify-center disabled:opacity-50">
                  <Icon.Speaker size={20} />
                </button>
              )}
            </div>
            {card.kind === 'grammar' && (
              <div className="flex flex-col gap-2 mt-1">
                {card.grammarPattern && <p className="font-mono text-rose-700 dark:text-rose-300">{card.grammarPattern}</p>}
                {card.practicePrompt && <p dir="rtl" className="text-sm text-slate-600 dark:text-slate-300">{card.practicePrompt}</p>}
              </div>
            )}
            {!revealed && cardMode === 'flip' && card.kind !== 'grammar' && card.sourceSentence && (
              <p className="mt-1 max-w-xl font-read text-sm italic text-ink-muted dark:text-slate-400"><LinkedText text={card.sourceSentence} /></p>
            )}
          </div>

          {card.kind === 'grammar' && (
            <GrammarPractice key={`${card.id}-${index}`} card={card} revealed={revealed} aiOptions={aiOptions} onReveal={() => setRevealed(true)} onSuggest={setSuggested} />
          )}

          {revealed ? (
            <>
              {answerState && (
                <p className={`text-center font-bold ${answerState === 'correct' ? 'text-emerald-700 dark:text-emerald-300' : clozeResult === 'close' ? 'text-amber-800 dark:text-amber-200' : 'text-red-700 dark:text-red-300'}`}>
                  {answerState === 'correct' ? 'درست نوشتی.'
                    : clozeResult === 'close' ? <>نزدیک بود: <bdi dir="ltr" className="font-en">{typed}</bdi></>
                    : <>نوشتی: «<bdi dir="auto">{typed}</bdi>»</>}
                </p>
              )}
              <CardAnswer card={card} places={places?.get(card.id)} />
              {current && onSaveCard && needsLeechHelp(current) && (
                <LeechPanel key={current.id} card={current} aiOptions={aiOptions} onDone={finishLeech} />
              )}
            </>
          ) : card.kind === 'grammar' ? null : cardMode === 'flip' || thinkOnly ? (
            <button type="button" onClick={() => setRevealed(true)}
              className="self-center inline-flex items-center gap-2 min-h-[56px] px-10 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold text-lg">
              نمایش پاسخ <Kbd className="text-white">Space</Kbd>
            </button>
          ) : (
            <form onSubmit={e => { e.preventDefault(); checkTyped(); }} className="flex flex-col items-center gap-3 w-full max-w-md self-center">
              <label htmlFor="typed-answer" className="text-sm text-ink-muted dark:text-slate-400">
                {cardMode === 'cloze' ? 'واژهٔ جاافتاده را همان‌طور که در جمله می‌آید بنویس' : mode === 'cloze' ? 'این کارت جملهٔ مناسبی ندارد؛ معنی فارسی را بنویس' : 'معنی فارسی را بنویس'}
              </label>
              <input id="typed-answer" ref={inputRef} dir={cardMode === 'cloze' ? 'ltr' : 'rtl'} value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off"
                autoCapitalize="off" spellCheck={false}
                className={`w-full text-center text-lg px-4 py-3 rounded-2xl border-2 border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 focus:border-brand-500 focus:outline-none ${cardMode === 'cloze' ? 'font-en' : ''}`} />
              <button type="submit" className="min-h-[52px] px-10 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-extrabold">بررسی</button>
            </form>
          )}

          {saveError && !revealed && <p role="alert" dir="rtl" className="text-center text-sm font-bold text-red-700 dark:text-red-300">{saveError}</p>}
          {/* Stays at the bottom of the screen while the answer scrolls: on a
              phone a full card is two to three screens long, and the buttons
              under it cost a long swipe for every card. */}
          {revealed && (
            <div className={`sticky z-10 -mx-5 -mb-5 md:-mx-8 md:-mb-8 px-3 md:px-8 pt-3 md:pb-6 rounded-b-[28px] border-t border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 ${aboveTabs ? 'bottom-[calc(3.4375rem+max(0.5rem,env(safe-area-inset-bottom)))] md:bottom-0 pb-3' : 'bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]'}`}>
            {saveError && <p role="alert" dir="rtl" className="pb-2 text-center text-sm font-bold text-red-700 dark:text-red-300">{saveError}</p>}
            <div className="grid grid-cols-4 gap-2 md:gap-2.5">
              {RATINGS.map(r => (
                <button key={r.rating} type="button" onClick={() => rate(r.rating)} aria-describedby={suggested === r.rating ? 'suggested-rating' : undefined}
                  className={`relative min-h-[64px] rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-colors ${r.className} ${suggested === r.rating ? 'ring-2 ring-offset-2 ring-brand-500 dark:ring-offset-slate-800' : ''}`}>
                  {suggested === r.rating && <span id="suggested-rating" className="absolute -top-2.5 rounded-full bg-brand-500 text-white text-[10px] px-2 py-0.5">پیشنهاد</span>}
                  <span className="font-extrabold">{r.label} <Kbd>{r.key}</Kbd></span>
                  <span className="text-xs">{intervalLabel(intervals[r.rating])}</span>
                </button>
              ))}
            </div>
            </div>
          )}
        </section>

        <aside className="hidden lg:flex flex-[1_1_15rem] max-w-xs flex-col gap-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-5 flex flex-col gap-2.5 text-sm text-slate-700 dark:text-slate-300">
            <h3 className="font-bold text-ink dark:text-white">میانبرها</h3>
            <p className="flex justify-between"><span>نمایش پاسخ</span><span dir="ltr" className="font-en text-ink-muted">Space</span></p>
            <p className="flex justify-between"><span>امتیازدهی</span><span dir="ltr" className="font-en text-ink-muted">1 2 3 4</span></p>
            <p className="flex justify-between"><span>پخش تلفظ</span><span dir="ltr" className="font-en text-ink-muted">P</span></p>
            <p className="flex justify-between"><span>واگرد آخرین پاسخ</span><span dir="ltr" className="font-en text-ink-muted">Z</span></p>
            <p className="flex justify-between"><span>پایان جلسه</span><span dir="ltr" className="font-en text-ink-muted">Esc</span></p>
          </div>
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-5 flex flex-col gap-2 text-sm text-slate-700 dark:text-slate-300">
            <h3 className="font-bold text-ink dark:text-white">این جلسه</h3>
            <p className="flex justify-between"><span>مرورها</span><span>{fa(reviews)}</span></p>
            {history.length > 0 && (
              <button type="button" onClick={undo} className="mt-1 min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600">واگرد آخرین پاسخ</button>
            )}
          </div>
        </aside>
      </div>

      <div className="sm:hidden flex flex-wrap items-center justify-center gap-3 px-3 pb-4 text-sm">
        <div role="group" aria-label="حالت مرور" className="flex flex-wrap justify-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          {MODES.map(m => (
            <button key={m} type="button" onClick={() => switchMode(m)} aria-pressed={mode === m}
              className={`min-h-[36px] px-3 rounded-lg ${mode === m ? 'bg-white dark:bg-slate-700 font-bold shadow-sm text-ink dark:text-white' : 'text-ink-muted dark:text-slate-400'}`}>
              {MODE_NAMES[m]}
            </button>
          ))}
        </div>
        {history.length > 0 && <button type="button" onClick={undo} className="text-ink-muted dark:text-slate-400">واگرد</button>}
      </div>
    </div>
    </LinkedContext.Provider>
  );
};
