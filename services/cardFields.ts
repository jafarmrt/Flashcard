// File: /services/cardFields.ts
// One spelling for the fields of a card that have a fixed set of values, or
// a fixed form. They come from many places (four AI prompts, six
// dictionaries, the card form, CSV files), each with its own way: a noun was
// "noun", "n.", "N." or "اسم", and code comparing two cards' parts of speech
// took them for different ones. Every place that saves a card goes through
// `standardCard`; old cards are changed only from the report on the words
// list (`standardPlan`), after the user has seen it.

import type { CardKind, Countability, Flashcard, PartOfSpeech } from '../types';
import { parseCardKind } from './cardKinds.js';
import { splitStyle, STYLE_FIELDS, styleText } from './cardStyle.js';
import { standardPronunciation } from './ipa.js';
import { tidyMeaning } from './persianText.js';

export const PARTS_OF_SPEECH: PartOfSpeech[] = [
  'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'determiner', 'interjection',
];

export const POS_LABEL: Record<PartOfSpeech, string> = {
  noun: 'اسم',
  verb: 'فعل',
  adjective: 'صفت',
  adverb: 'قید',
  pronoun: 'ضمیر',
  preposition: 'حرف اضافه',
  conjunction: 'حرف ربط',
  determiner: 'تعیین‌کننده',
  interjection: 'صوت',
};

// For AI prompts and schemas: the only values asked for.
export const POS_CHOICES = PARTS_OF_SPEECH.map(p => `"${p}"`).join(', ');

const POS_WORDS: Record<string, PartOfSpeech> = {
  n: 'noun', noun: 'noun', nouns: 'noun', name: 'noun', اسم: 'noun',
  v: 'verb', vb: 'verb', vt: 'verb', vi: 'verb', verb: 'verb', verbs: 'verb', modal: 'verb', aux: 'verb', auxiliary: 'verb', فعل: 'verb',
  adj: 'adjective', adjective: 'adjective', صفت: 'adjective',
  adv: 'adverb', adverb: 'adverb', قید: 'adverb',
  pron: 'pronoun', pronoun: 'pronoun', ضمیر: 'pronoun',
  prep: 'preposition', preposition: 'preposition', اضافه: 'preposition',
  conj: 'conjunction', conjunction: 'conjunction', ربط: 'conjunction',
  det: 'determiner', determiner: 'determiner', article: 'determiner', numeral: 'determiner', num: 'determiner',
  interj: 'interjection', interjection: 'interjection', exclamation: 'interjection', صوت: 'interjection',
};

// The one part of speech a text names, however it is written. Nothing when
// it names none ("idiom") or more than one ("noun, verb"): which of them the
// card teaches is not guessed.
export const parsePartOfSpeech = (value: unknown): PartOfSpeech | undefined => {
  const words = String(value ?? '').toLowerCase().replace(/ي/g, 'ی').split(/[^\p{L}]+/u);
  const found = new Set(words.map(w => (Object.hasOwn(POS_WORDS, w) ? POS_WORDS[w] : undefined)).filter((p): p is PartOfSpeech => !!p));
  return found.size === 1 ? [...found][0] : undefined;
};

// Some sources write what kind of term it is where the part of speech goes.
const kindInPartOfSpeech = (value: unknown): CardKind | undefined => {
  const p = String(value ?? '').toLowerCase();
  if (/\bidiom/.test(p)) return 'idiom';
  if (/\bslang\b/.test(p)) return 'slang';
  if (/\bcollocation/.test(p)) return 'collocation';
  if (/\b(expression|saying|proverb)\b/.test(p)) return 'expression';
  if (/\bphrasal\b|\bphr\b\.?\s*v/.test(p)) return 'phrase';
  return undefined;
};

// What is stored: a known part of speech, nothing for a text that names only
// a kind, or the text as it is when it is not clear (the report lists it).
export const standardPartOfSpeech = (value: unknown): string => {
  const text = String(value ?? '').trim();
  const pos = parsePartOfSpeech(text);
  if (pos) return pos;
  return kindInPartOfSpeech(text) || /^(phrase|grammar|word|multi-?word|none|n\/a|-+|—)\.?$/i.test(text) ? '' : text;
};

// As shown to the learner.
export const posLabel = (value: unknown): string => {
  const pos = parsePartOfSpeech(value);
  return pos ? POS_LABEL[pos] : standardPartOfSpeech(value);
};

export const samePartOfSpeech = (a: unknown, b: unknown): boolean => {
  const pos = parsePartOfSpeech(a);
  return !!pos && pos === parsePartOfSpeech(b);
};

// --- Countable or not ---

export const COUNTABILITY_LABEL: Record<Countability, string> = {
  countable: 'قابل شمارش',
  uncountable: 'غیرقابل شمارش',
  both: 'قابل شمارش و غیرقابل شمارش',
};

export const parseCountability = (value: unknown): Countability | undefined => {
  const v = String(value ?? '').trim().toLowerCase();
  if (/^(both|countable (and|or) uncountable|c\/u|u\/c)$/.test(v)) return 'both';
  if (/^(uncountable|non-?countable|mass|u)$/.test(v)) return 'uncountable';
  if (/^(countable|count|c)$/.test(v)) return 'countable';
  return undefined;
};

// --- The term itself ---

const OBJECTS: Record<string, string> = {
  something: 'sth', someone: 'sb', somebody: 'sb', smb: 'sb', sth: 'sth', sb: 'sb',
  "someone's": "sb's", "somebody's": "sb's", "sb's": "sb's",
};
const OBJECT = "(?:something|someone|somebody|smb|sth|sb)(?:'s)?";
const isObject = (word: string) => Object.hasOwn(OBJECTS, word.toLowerCase().replace(/\.$/, ''));
const realWords = (term: string) => term.split(/\s+/).filter(w => w && !isObject(w.replace(/[()]/g, '')));

// "to decide (something)." -> "decide sth". A proper name keeps its capital,
// a saying its "to" and its question mark, an abbreviation its dots.
export const tidyTerm = (front: string, partOfSpeech?: string, kind?: CardKind): string => {
  const verb = kind === 'phrase' || parsePartOfSpeech(partOfSpeech) === 'verb';
  let term = front.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  term = term.replace(new RegExp(`\\((${OBJECT}(?:\\s*/\\s*${OBJECT})*)\\.?\\)`, 'gi'), '$1');
  if (/[,;:]$/.test(term)) term = term.slice(0, -1).trim();
  if (/[^.\s]{2,}\.$/.test(term) && !/\.[^.]*\.$/.test(term) && !/\b(mr|mrs|ms|dr|st|vs|jr|sr|etc|prof|dept|approx)\.$/i.test(term)) term = term.slice(0, -1);
  if (verb) {
    if (/^to \S/i.test(term)) term = term.slice(3);
    // Only where an object stands: "something" can be the word itself.
    term = term.split(' ').map((w, i) => (i > 0 && isObject(w) ? OBJECTS[w.toLowerCase().replace(/\.$/, '')] : w)).join(' ');
    if (/^[A-Z][a-z]+( |$)/.test(term)) term = term[0].toLowerCase() + term.slice(1);
  }
  return term || front.trim();
};

// A term without the places of its object, as a reader meets it in a book:
// "decide sth" is met as "decide".
export const withoutObjects = (term: string): string => realWords(term).join(' ');

const PARTICLES = new Set(['up', 'out', 'off', 'down', 'over', 'away', 'back', 'through', 'along', 'around', 'into', 'across', 'after', 'on', 'in', 'about', 'apart', 'forward', 'upon', 'with', 'for']);
const NOT_VERBS = new Set(['a', 'an', 'the', 'in', 'on', 'at', 'by', 'of', 'for', 'from', 'to', 'with', 'all', 'no', 'one', 'as', 'over', 'out', 'up', 'down', 'off', 'once', 'every', 'some', 'any', 'and', 'or', 'not', 'under', 'after', 'before']);

// What kind of term it is when its source did not say.
export const inferKind = (front: string, partOfSpeech?: string): CardKind => {
  const words = realWords(front.toLowerCase().trim());
  const named = kindInPartOfSpeech(partOfSpeech);
  if (words.length < 2) return named && named !== 'phrase' ? named : 'word';
  if (named) return named;
  const pos = parsePartOfSpeech(partOfSpeech);
  if (pos) return pos === 'verb' ? 'phrase' : 'multiword';
  return !NOT_VERBS.has(words[0]) && PARTICLES.has(words[1]) ? 'phrase' : 'multiword';
};

const standardKind = (kind: unknown, front: string, partOfSpeech?: string): CardKind | undefined => {
  const known = parseCardKind(kind);
  const many = realWords(front).length > 1;
  if (!known || known === 'word') {
    const inferred = inferKind(front, partOfSpeech);
    // No kind means a word; writing that on every old card changes nothing.
    return inferred === 'word' ? known : inferred;
  }
  // Every term of several words used to be called a phrasal verb.
  if (known === 'phrase') {
    const named = kindInPartOfSpeech(partOfSpeech);
    if (named) return named;
    const pos = parsePartOfSpeech(partOfSpeech);
    if (many && pos && pos !== 'verb') return 'multiword';
  }
  return known;
};

// --- A whole card ---

type Standard = Pick<Flashcard, 'front'> & Partial<Pick<Flashcard, 'back' | 'pronunciation' | 'partOfSpeech' | 'kind' | 'wordFamily' | 'register' | (typeof STYLE_FIELDS)[number]>>;

// The card with these fields in their standard form; the same object when
// they are already. Grammar cards name a structure and are left alone.
export const standardCard = <T extends Standard>(card: T): T => {
  if (card.kind === 'grammar') return card;
  const next: T = { ...splitStyle(card) };
  // The kind is read first: it may be written where the part of speech goes.
  const kind = standardKind(card.kind, card.front, card.partOfSpeech);
  if (kind) next.kind = kind;
  if (card.partOfSpeech !== undefined) next.partOfSpeech = standardPartOfSpeech(card.partOfSpeech);
  next.front = tidyTerm(card.front, card.partOfSpeech, kind);
  if (card.back) next.back = tidyMeaning(card.back);
  if (card.pronunciation) next.pronunciation = standardPronunciation(card.pronunciation);
  if (card.wordFamily?.some(m => (m.partOfSpeech || '') !== standardPartOfSpeech(m.partOfSpeech))) {
    next.wordFamily = card.wordFamily.map(({ partOfSpeech, ...m }) => {
      const pos = standardPartOfSpeech(partOfSpeech);
      return pos ? { ...m, partOfSpeech: pos } : m;
    });
  }
  return (['front', 'back', 'pronunciation', 'kind', 'partOfSpeech', 'wordFamily', 'register', ...STYLE_FIELDS] as const).some(f => next[f] !== card[f]) ? next : card;
};

// --- The report on old cards ---

export interface StandardChange { from: string; to: string; count: number; terms: string[] }

export interface StandardPlan {
  cards: number; // how many would change
  partOfSpeech: StandardChange[];
  kind: StandardChange[];
  front: { from: string; to: string }[];
  pronunciation: { term: string; from: string; to: string }[];
  meaning: { term: string; from: string; to: string }[]; // where the difference can be seen
  letters: number; // cards whose meaning changes only in letters that look the same, or in spaces
  style: { term: string; from: string; to: string }[];
  family: number; // cards whose word family would change
  unclear: Flashcard[]; // a part of speech that names none or several: the user picks
}

export const isUnclear = (card: Pick<Flashcard, 'partOfSpeech' | 'kind'>): boolean =>
  card.kind !== 'grammar' && !!standardPartOfSpeech(card.partOfSpeech) && !parsePartOfSpeech(card.partOfSpeech);

// A meaning without what the eye does not see.
const looks = (text: string): string => text.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[^\p{L}\p{N}\p{P}]/gu, '');

export const standardPlan = (all: Flashcard[]): StandardPlan => {
  const plan: StandardPlan = { cards: 0, partOfSpeech: [], kind: [], front: [], pronunciation: [], meaning: [], letters: 0, style: [], family: 0, unclear: [] };
  const pos = new Map<string, StandardChange>();
  const kinds = new Map<string, StandardChange>();
  const note = (map: Map<string, StandardChange>, from: string, to: string, term: string) => {
    const change = map.get(`${from}\n${to}`) || { from, to, count: 0, terms: [] };
    change.count++;
    if (change.terms.length < 3) change.terms.push(term);
    map.set(`${from}\n${to}`, change);
  };
  for (const card of all) {
    if (card.isDeleted) continue;
    if (isUnclear(card)) plan.unclear.push(card);
    const next = standardCard(card);
    if (next === card) continue;
    plan.cards++;
    if (next.partOfSpeech !== card.partOfSpeech) note(pos, card.partOfSpeech || '', next.partOfSpeech || '', card.front);
    if (next.kind !== card.kind) note(kinds, card.kind || '', next.kind || '', card.front);
    if (next.front !== card.front) plan.front.push({ from: card.front, to: next.front });
    if (next.pronunciation !== card.pronunciation) plan.pronunciation.push({ term: card.front, from: card.pronunciation || '', to: next.pronunciation || '' });
    if (next.back !== card.back) {
      if (looks(next.back) === looks(card.back)) plan.letters++;
      else plan.meaning.push({ term: card.front, from: card.back, to: next.back });
    }
    if (next.register !== card.register) plan.style.push({ term: card.front, from: card.register || '', to: styleText(next) });
    if (next.wordFamily !== card.wordFamily) plan.family++;
  }
  const most = (map: Map<string, StandardChange>) => [...map.values()].sort((a, b) => b.count - a.count);
  return { ...plan, partOfSpeech: most(pos), kind: most(kinds) };
};
