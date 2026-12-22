// File: /services/examples.ts
// A card's example sentences with their Persian translations. The
// translations are a list of their own, in the order of the sentences, so
// everything that reads the sentences (gaps, listening, the podcast) stays
// as it was; whatever changes the sentences goes through here, so a
// translation never ends up under another sentence.

import type { Flashcard } from '../types';

export interface Example { text: string; meaning?: string }

type WithExamples = Partial<Pick<Flashcard, 'exampleSentenceTarget' | 'exampleMeanings'>>;

export const examplesOf = (card: WithExamples): Example[] => {
  // Older cards kept one string where there is now a list.
  const texts: unknown = card.exampleSentenceTarget;
  const list = Array.isArray(texts) ? texts : texts ? [texts] : [];
  return list.map((text, i) => {
    const meaning = card.exampleMeanings?.[i]?.trim();
    return { text: String(text), ...(meaning ? { meaning } : {}) };
  });
};

// Both fields for a card; `exampleMeanings` is always named, so spreading
// them over a card also clears translations of sentences that are gone.
export const exampleFields = (list: Example[]): Pick<Flashcard, 'exampleSentenceTarget' | 'exampleMeanings'> => {
  const kept = list.filter(e => e.text.trim());
  return {
    exampleSentenceTarget: kept.map(e => e.text.trim()),
    exampleMeanings: kept.some(e => e.meaning?.trim()) ? kept.map(e => e.meaning?.trim() || '') : undefined,
  };
};

// "He avoided it. = از آن دوری کرد", one per line, as typed in the card form.
// Only an "=" with Persian after it divides: a sentence may hold one itself.
export const examplesText = (list: Example[]): string =>
  list.map(e => (e.meaning ? `${e.text} = ${e.meaning}` : e.text)).join('\n');

export const parseExamplesText = (value: string): Example[] =>
  value.split('\n').map((line): Example => {
    const at = line.lastIndexOf('=');
    const meaning = at >= 0 ? line.slice(at + 1).trim() : '';
    return meaning && /[\u0600-\u06FF]/.test(meaning) ? { text: line.slice(0, at).trim(), meaning } : { text: line.trim() };
  }).filter(e => e.text);

// Examples in an AI reply: {"text", "meaning"} objects, or plain sentences.
export const parseExamples = (value: unknown, max = 3): Example[] =>
  (Array.isArray(value) ? value : value ? [value] : []).map((raw: any): Example => {
    if (typeof raw === 'string') return { text: raw.trim() };
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const meaning = str(raw?.meaning ?? raw?.translation);
    return { text: str(raw?.text ?? raw?.sentence), ...(meaning ? { meaning } : {}) };
  }).filter(e => e.text).slice(0, max);
