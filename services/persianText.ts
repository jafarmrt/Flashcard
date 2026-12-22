// File: /services/persianText.ts
// Persian text typed or sent in more than one way: Arabic ي and ك, a space
// where a half-space (ZWNJ) belongs, a comma, a semicolon or a line break
// between two meanings. Cards keep one way, and a search finds them all.

const ZWNJ = '\u200c';
const PERSIAN = '\u0621-\u063a\u0641-\u064a\u067e\u0686\u0698\u06a9\u06af\u06c0\u06cc';
const HAS_PERSIAN = new RegExp(`[${PERSIAN}]`);

const persianLetters = (text: string): string => text
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  // Stretching, and marks that only set a direction, are not part of a word.
  .replace(/[\u0640\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');

const halfSpaces = (text: string): string => text
  .replace(new RegExp(`(^|[^${PERSIAN}${ZWNJ}])(ن?می) (?=[${PERSIAN}]{2})`, 'g'), `$1$2${ZWNJ}`)
  .replace(new RegExp(`([${PERSIAN}]) (ها(?:ی(?:ی|م|ت|ش|مان|تان|شان)?)?)(?![${PERSIAN}${ZWNJ}])`, 'g'), `$1${ZWNJ}$2`)
  .replace(/\u200c{2,}/g, ZWNJ)
  .replace(/\u200c+(?=[^\p{L}\p{M}]|$)|(^|[^\p{L}\p{M}])\u200c+/gu, '$1');

// A card's Persian meaning: Persian letters, half-spaces, «،» between the
// meanings and no full stop at the end. The words themselves never change,
// and a meaning of whole sentences keeps its punctuation.
export const tidyMeaning = (back: string): string => {
  const plain = back.replace(/[ \t\u00a0]+/g, ' ').trim();
  if (!HAS_PERSIAN.test(plain)) return plain;
  let text = halfSpaces(persianLetters(plain));
  text = text
    .replace(/\s*\n\s*/g, '، ')
    .replace(/\s+[/|]\s+/g, '، ')
    // Not between digits or English words: "1,000", "(n., v.)".
    .replace(/(.?)\s*[,;؛،]\s*(?=(.?))/gu, (all, before: string, after: string) =>
      (/[\w.\p{N}]/u.test(before) && /[\w\p{N}]/u.test(after) ? all : `${before}، `))
    .replace(/(?:،\s*)+/g, '، ')
    .replace(/^[،\s]+|[،\s]+$/g, '')
    .replace(/ {2,}/g, ' ');
  if (/[^.]\.$/.test(text) && !/[.!?؟]/.test(text.slice(0, -1))) text = text.slice(0, -1).trim();
  return text;
};

// --- Search ---

// For comparing only: the marks over letters and the forms of alef are
// dropped too.
const plainKey = (text: string): string => persianLetters(text.toLowerCase())
  .replace(/[\u064b-\u0655\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ۀ/g, 'ه').replace(/\s+/g, ' ');

// Whether any of the texts holds what was typed. A half-space counts as a
// space and as nothing: «می‌رود» is found as «می رود» and as «میرود».
export const searchMatcher = (query: string): ((...texts: (string | undefined)[]) => boolean) => {
  const key = plainKey(query).trim();
  const spaced = key.replace(/\u200c/g, ' ');
  const joined = key.replace(/\u200c/g, '');
  return (...texts) => !key || texts.some(t => {
    if (!t) return false;
    const text = plainKey(t);
    return text.replace(/\u200c/g, ' ').includes(spaced) || text.replace(/\u200c/g, '').includes(joined);
  });
};
