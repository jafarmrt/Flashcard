// What the reader marks on each word of a section: how well its card is
// known (the coloured underline) and which item of the reader's list it
// belongs to. One rule finds a word's card everywhere (services/cardLookup):
// a phrase's card marks each of its words, a single word its own card or the
// card of a form it surely is.

import type { Flashcard } from '../types';
import { cardForTerm, type CardIndex } from './cardLookup';
import { isKnownTerm } from './knownWords';
import { cardsInText } from './library';
import { sureForms } from './lemma';
import { masteryStage } from './masteryService';
import { phraseRanges, type ReaderSection } from './readerText';
import { cleanProseForExtraction } from './scriptText';
import { normalizeTerm } from './vocabMerge';

export type Mastery = 'new' | 'learning' | 'learned';
export const masteryOf = (card: Flashcard): Mastery => {
  const stage = masteryStage(card);
  return stage <= 1 ? 'new' : stage <= 3 ? 'learning' : 'learned';
};

// Each word's mastery, if it has a card. Words on the "I know it" list or
// inside speaker headers / stage cues stay plain.
export const masteryMarks = (section: ReaderSection, cards: Flashcard[], index: CardIndex, known: Set<string>): (Mastery | undefined)[] => {
  const at: (Mastery | undefined)[] = new Array(section.words.length);
  const prose = section.scriptSpans ? cleanProseForExtraction(section.text) : section.text;
  for (const { card } of cardsInText<Flashcard>(prose, cards)) {
    const key = normalizeTerm(card.front);
    if (key.includes(' ')) for (const [a, b] of phraseRanges(section, key)) for (let i = a; i <= b; i++) at[i] ??= masteryOf(card);
  }
  for (const w of section.words) {
    if (section.nonProseWords?.has(w.i)) { at[w.i] = undefined; continue; }
    if (isKnownTerm(w.text, known)) { at[w.i] = undefined; continue; }
    if (at[w.i]) continue;
    const card = cardForTerm(index, w.text);
    if (card) at[w.i] = masteryOf(card);
  }
  return at;
};

// The reader's list items as the marks need them.
export interface MarkItem { uid: string; key: string; front: string; kind?: string; forms: string[]; ranges?: [number, number][]; at?: number }

// Each word's item in the list, if any: a phrase where it occurs, a single
// word in any form it surely is.
export const itemMarks = (section: ReaderSection, items: MarkItem[]): (string | undefined)[] => {
  const at: (string | undefined)[] = new Array(section.words.length);
  const singles = new Map<string, string>();
  for (const it of items) {
    if (it.kind === 'grammar') continue;
    if (it.at !== undefined && section.nonProseWords?.has(it.at)) {
      at[it.at] = it.uid;
      continue;
    }
    const ranges = [...(it.ranges || []), ...(it.key.includes(' ') ? phraseRanges(section, it.front) : [])];
    for (const [a, b] of ranges) for (let i = a; i <= b; i++) at[i] = it.uid;
    if (!it.key.includes(' ')) {
      singles.set(it.key, it.uid);
      for (const form of it.forms) singles.set(normalizeTerm(form), it.uid);
    }
  }
  for (const w of section.words) {
    if (section.nonProseWords?.has(w.i)) continue;
    if (at[w.i] !== undefined) continue;
    at[w.i] = sureForms(w.text).map(f => singles.get(normalizeTerm(f))).find(Boolean);
  }
  return at;
};
