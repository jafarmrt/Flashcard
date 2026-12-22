import { Collocation, Flashcard, Deck, CardKind } from '../types';
import { parseCardKind } from './cardKinds';
import { familyText, synonymsText } from './cardExtras';

// Columns of an export. Lists are joined with "; ", collocations as
// "phrase = meaning". Older exports have only the first eight columns.
const HEADERS = [
  'front', 'back', 'deckName', 'pronunciation', 'partOfSpeech',
  'definition', 'exampleSentenceTarget', 'notes',
  'kind', 'sourceSentence', 'collocations', 'grammarPattern', 'practicePrompt',
  'level', 'grammarId',
  'synonyms', 'commonMistake', 'register', 'wordFamily', 'wordRoot', 'reference', 'themes',
  'usage', 'countability', 'exampleMeanings', 'formality', 'variety', 'frequency',
] as const;

// A ";" inside an item is written "\;", so a definition holding one comes
// back whole.
const joinList = (items: string[]): string => items.map(i => i.replace(/\s*\n\s*/g, ' ').replace(/;/g, '\\;')).join('; ');

// A list with a place for each example; an empty cell cannot be told apart.
const NO_MEANING = '—';

const escapeCSV = (value: string | string[] | undefined): string => {
  if (value === undefined || value === null) return '';
  const str = Array.isArray(value) ? joinList(value) : String(value);
  return /[",\r\n]/.test(str) || /^\s|\s$/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

export const convertToCSV = (cards: Flashcard[], decks: Deck[]): string => {
  const decksById = new Map(decks.map(deck => [deck.id, deck.name]));
  const rows = cards.map(card => {
    const rowData: Record<(typeof HEADERS)[number], string | string[] | undefined> = {
      front: card.front,
      back: card.back,
      deckName: decksById.get(card.deckId) || 'Unknown',
      pronunciation: card.pronunciation,
      partOfSpeech: card.partOfSpeech,
      definition: card.definition,
      exampleSentenceTarget: card.exampleSentenceTarget,
      notes: card.notes,
      kind: card.kind,
      sourceSentence: card.sourceSentence,
      collocations: (card.collocations || []).map(c => (c.meaning ? `${c.phrase} = ${c.meaning}` : c.phrase)),
      grammarPattern: card.grammarPattern,
      practicePrompt: card.practicePrompt,
      level: card.level,
      grammarId: card.grammarId,
      synonyms: card.synonyms?.length ? card.synonyms.map(s => synonymsText([s])) : undefined,
      commonMistake: card.commonMistake,
      register: card.register,
      wordFamily: card.wordFamily?.length ? card.wordFamily.map(m => familyText([m])) : undefined,
      wordRoot: card.wordRoot,
      reference: card.reference,
      themes: card.themes?.length ? card.themes : undefined,
      usage: card.usage?.length ? card.usage : undefined,
      countability: card.countability,
      formality: card.formality,
      variety: card.variety,
      frequency: card.frequency,
      exampleMeanings: card.exampleMeanings?.some(Boolean) ? card.exampleMeanings.map(m => m || NO_MEANING) : undefined,
    };
    return HEADERS.map(header => escapeCSV(rowData[header])).join(',');
  });
  return [HEADERS.join(','), ...rows].join('\r\n');
};

// RFC 4180: quoted fields may hold commas, quotes ("") and line breaks; empty
// fields are kept. A byte-order mark (added for Excel) is ignored.
export const parseCSVRows = (csvText: string): string[][] => {
  const text = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field.trim() === '') {
      quoted = true;
      field = '';
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
};

export const parseCSV = (csvText: string): Record<string, string>[] => {
  const [headerRow, ...rows] = parseCSVRows(csvText);
  if (!headerRow) return [];
  const headers = headerRow.map(h => h.trim());
  return rows.map(values => headers.reduce((obj, header, index) => {
    obj[header] = (values[index] ?? '').trim();
    return obj;
  }, {} as Record<string, string>));
};

// "a; b" -> ["a", "b"], without empty entries.
export const splitList = (value: string | undefined): string[] =>
  (value || '').replace(/\\;/g, '\u0000').split(';').map(s => s.replace(/\u0000/g, ';').trim()).filter(Boolean);

// "phrase = meaning; other" -> [{ phrase, meaning }, { phrase }]
export const parseCollocations = (value: string | undefined): Collocation[] =>
  splitList(value).map(item => {
    const at = item.indexOf('=');
    const meaning = at >= 0 ? item.slice(at + 1).trim() : '';
    const phrase = (at >= 0 ? item.slice(0, at) : item).trim();
    return meaning ? { phrase, meaning } : { phrase };
  }).filter(c => c.phrase);

export const parseExampleMeanings = (value: string | undefined): string[] =>
  splitList(value).map(m => (m === NO_MEANING ? '' : m));

export const parseKind = (value: string | undefined): CardKind | undefined => parseCardKind(value);

// Saves a CSV as a file. The byte-order mark makes Excel read it as UTF-8.
export const downloadCSV = (filename: string, csv: string) => {
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
