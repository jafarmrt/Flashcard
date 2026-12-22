// File: /services/cardLookup.ts
// The user's own card for a word met in a text. Reading a book, a word that
// already has a card should show what the card says at once (no dictionary,
// no network): the meaning the user chose and is learning. The same during a
// review, for the words of the card's sentences.

import type { Flashcard } from '../types';
import { baseGuesses, fitsPartOfSpeech } from './lemma.js';
import { normalizeTerm } from './vocabMerge.js';
import { withoutObjects } from './cardFields.js';

export type CardIndex = Map<string, Flashcard>;

// A card for "decide sth" is also the card of "decide", unless that word
// has one of its own.
export const addBareTerms = (index: CardIndex, cards: Flashcard[]): void => {
  for (const card of cards) {
    if (card.isDeleted || card.kind === 'grammar') continue;
    const bare = normalizeTerm(withoutObjects(card.front));
    if (bare && !index.has(bare)) index.set(bare, card);
  }
};

// Grammar cards are named after a structure, not a word: they are left out.
export const indexCards = (cards: Flashcard[]): CardIndex => {
  const index: CardIndex = new Map();
  for (const card of cards) {
    if (card.isDeleted || card.kind === 'grammar') continue;
    const key = normalizeTerm(card.front);
    if (key && !index.has(key)) index.set(key, card);
  }
  addBareTerms(index, cards);
  return index;
};

// The card for a word as written ("decided"), or for one of its base forms
// ("decide") when the card's part of speech allows that ending (services/
// lemma baseGuesses). `exact`: the word is the card's own; `sure`: the
// guess can be trusted to show, highlight or add to the card. A phrase is
// matched as a whole.
export interface CardMatch { card: Flashcard; exact: boolean; sure: boolean }

export const matchCard = (index: CardIndex, term: string): CardMatch | undefined => {
  const key = normalizeTerm(term);
  if (!key) return undefined;
  const exact = index.get(key);
  if (exact) return { card: exact, exact: true, sure: true };
  if (key.includes(' ')) return undefined;
  let unsure: CardMatch | undefined;
  for (const guess of baseGuesses(key)) {
    const card = index.get(normalizeTerm(guess.form));
    if (!card || !fitsPartOfSpeech(guess.role, card.partOfSpeech)) continue;
    if (guess.sure) return { card, exact: false, sure: true };
    unsure ??= { card, exact: false, sure: false };
  }
  return unsure;
};

// The card a word surely belongs to.
export const cardForTerm = (index: CardIndex, term: string): Flashcard | undefined => {
  const match = matchCard(index, term);
  return match?.sure ? match.card : undefined;
};
