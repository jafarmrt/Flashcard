// File: /services/cardStyle.ts
// A term's style as three choices: how formal it is, where it is said, and
// how common it is. They were one free Persian text («رسمی · بیشتر نوشتاری ·
// کم‌کاربرد»), which no list could be filtered by. What the choices do not
// say («بیشتر نوشتاری») stays in `register` as a short explanation.

import type { Flashcard, Formality, Frequency, Variety } from '../types';
import { tidyMeaning } from './persianText.js';

export const STYLE_FIELDS = ['formality', 'variety', 'frequency'] as const;
export type StyleField = (typeof STYLE_FIELDS)[number];
export type StyleFields = Partial<Pick<Flashcard, StyleField | 'register'>>;

export const FORMALITY_LABEL: Record<Formality, string> = { formal: 'رسمی', neutral: 'خنثی', informal: 'محاوره‌ای', slang: 'عامیانه' };
export const VARIETY_LABEL: Record<Variety, string> = { british: 'بریتانیایی', american: 'آمریکایی', both: 'هر دو' };
export const FREQUENCY_LABEL: Record<Frequency, string> = { high: 'پرکاربرد', medium: 'رایج', low: 'کم‌کاربرد' };
export const STYLE_LABEL: Record<StyleField, Record<string, string>> = { formality: FORMALITY_LABEL, variety: VARIETY_LABEL, frequency: FREQUENCY_LABEL };

const WORDS: Record<StyleField, Record<string, string[]>> = {
  formality: {
    formal: ['formal', 'رسمی'],
    neutral: ['neutral', 'خنثی', 'معمولی'],
    informal: ['informal', 'colloquial', 'محاوره ای', 'غیررسمی', 'غیر رسمی', 'خودمانی', 'دوستانه'],
    slang: ['slang', 'عامیانه', 'کوچه بازاری'],
  },
  variety: {
    british: ['british', 'uk', 'بریتانیایی', 'انگلیسی بریتانیایی', 'بریتیش'],
    american: ['american', 'us', 'آمریکایی', 'امریکایی', 'انگلیسی آمریکایی', 'انگلیسی امریکایی', 'امریکن', 'آمریکن'],
    both: ['both', 'هر دو', 'بریتانیایی و آمریکایی', 'آمریکایی و بریتانیایی', 'هم بریتانیایی و هم آمریکایی', 'هم بریتانیایی هم آمریکایی', 'هم آمریکایی و هم بریتانیایی'],
  },
  frequency: {
    high: ['high', 'very common', 'پرکاربرد', 'پر کاربرد', 'بسیار پرکاربرد', 'خیلی پرکاربرد', 'بسیار رایج', 'خیلی رایج'],
    medium: ['medium', 'common', 'رایج', 'متداول', 'نسبتا رایج', 'نسبتا پرکاربرد'],
    low: ['low', 'rare', 'uncommon', 'کم کاربرد', 'نسبتا کم کاربرد', 'نادر', 'کمیاب'],
  },
};
const styleKey = (value: unknown): string => tidyMeaning(String(value ?? '').toLowerCase()).replace(/\u200c/g, ' ').replace(/[ًٌٍَُِّْ]/g, '').replace(/[.\s]+/g, ' ').trim();
const VALUES = new Map<string, [StyleField, string]>(
  STYLE_FIELDS.flatMap(field => Object.entries(WORDS[field]).flatMap(([value, words]) => words.map((w): [string, [StyleField, string]] => [styleKey(w), [field, value]]))),
);

// One of a field's values, in English or as its Persian name.
export const parseStyle = <F extends StyleField>(field: F, value: unknown): Flashcard[F] | undefined => {
  const found = VALUES.get(styleKey(value));
  return found?.[0] === field ? (found[1] as Flashcard[F]) : undefined;
};

// The choices written in the free text are taken out of it; the rest stays.
// Two different values of one choice («رسمی / خنثی»), or one that differs
// from what is already chosen, are not decided here: the text keeps them.
export const splitStyle = <T extends StyleFields>(card: T): T => {
  const register = card.register?.trim();
  if (!register) return card;
  const found = new Map<StyleField, Set<string>>();
  const parts: { text: string; value?: [StyleField, string] }[] = [];
  const read = (text: string) => {
    const value = VALUES.get(styleKey(text));
    parts.push({ text, value });
    if (value) found.set(value[0], (found.get(value[0]) || new Set()).add(value[1]));
    return !!value;
  };
  for (const piece of register.split(/\s*[·•،,؛;|\n/]\s*/).map(p => p.trim()).filter(Boolean)) {
    if (VALUES.has(styleKey(piece))) { read(piece); continue; }
    // «رسمی (نوشتاری)», «رسمی و کم‌کاربرد»
    const inner = piece.split(/\s+و\s+|[()]/).map(p => p.trim()).filter(Boolean);
    if (inner.some(p => VALUES.has(styleKey(p)))) inner.forEach(read);
    else parts.push({ text: piece });
  }
  const taken = (value?: [StyleField, string]) =>
    !!value && found.get(value[0])!.size === 1 && (!card[value[0]] || card[value[0]] === value[1]);
  if (!parts.some(p => taken(p.value))) return card;
  const next: T = { ...card };
  for (const p of parts) if (taken(p.value)) (next as Record<string, unknown>)[p.value![0]] = p.value![1];
  const rest = parts.filter(p => !taken(p.value)).map(p => p.text).join(' · ');
  if (rest) next.register = rest; else delete next.register;
  return next;
};

// As shown to the learner. That a term is said everywhere tells nothing.
export const styleText = (card: StyleFields): string => [
  card.formality && FORMALITY_LABEL[card.formality],
  card.variety && card.variety !== 'both' && VARIETY_LABEL[card.variety],
  card.frequency && FREQUENCY_LABEL[card.frequency],
  card.register?.trim(),
].filter(Boolean).join(' · ');

export const hasStyle = (card: StyleFields): boolean => !!(card.formality || card.variety || card.frequency || card.register);
