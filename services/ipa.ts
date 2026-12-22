// File: /services/ipa.ts
// One way to write a card's pronunciation: IPA between slashes. It used to
// come with slashes, with brackets, or bare, and Merriam-Webster often gives
// only its own respelling ("ri-ˈlək-tənt"), which was saved as if it were
// IPA. Its symbols stand for fixed sounds, so they can be written in IPA.

// Letters of the respelling, longest first (as decomposed Unicode: "ā" is
// "a" and a mark). [symbol, IPA, IPA when the syllable has stress]
const RESPELLING: [string, string, string?][] = [
  ['t\u035fh', 'ð'], ['th\u035f', 'ð'], ['k\u035f', 'x'],
  ['au\u0307', 'aʊ'], ['o\u0307i', 'ɔɪ'], ['\u0259r', 'ɚ', 'ɜːr'],
  ['a\u0304', 'eɪ'], ['e\u0304', 'i', 'iː'], ['i\u0304', 'aɪ'], ['o\u0304', 'oʊ'],
  ['a\u0308', 'ɑː'], ['a\u0307', 'ɑː'], ['u\u0308', 'uː'], ['u\u0307', 'ʊ'], ['o\u0307', 'ɔː'],
  ['ch', 'tʃ'], ['sh', 'ʃ'], ['zh', 'ʒ'], ['th', 'θ'],
  ['\u0259', 'ə', 'ʌ'], ['ᵊ', 'ə'], ['a', 'æ'], ['e', 'ɛ'], ['i', 'ɪ'], ['j', 'dʒ'], ['y', 'j'], ['g', 'ɡ'],
];

export const respellingToIpa = (value: string): string => {
  // Other ways to say it follow a comma; the first is the usual one.
  const first = value.normalize('NFD').replace(/[\\/[\]]/g, '').replace(/\(([ˈˌ])\)/g, '').split(/[,;]/)[0].trim();
  let out = '';
  let stressed = false;
  for (let i = 0; i < first.length;) {
    const ch = first[i];
    if (ch === 'ˈ' || ch === 'ˌ') { stressed = true; out += ch; i++; continue; }
    if (ch === '-') {
      stressed = false;
      // A stress mark already shows where the syllable starts.
      if (out && i < first.length - 1 && !/[ˈˌ]/.test(first[i + 1])) out += '.';
      i++;
      continue;
    }
    if (ch === ' ') stressed = false;
    const symbol = RESPELLING.find(([from]) => first.startsWith(from, i));
    out += symbol ? (stressed && symbol[2]) || symbol[1] : ch;
    i += symbol ? symbol[0].length : 1;
  }
  return out.normalize('NFC');
};

const ONLY_IPA = /[ɪʊæʌɑɒɔɛɜɚɝɐθðʃʒɡɹɾʔː]/;
const ONLY_RESPELLING = /[aeio]\u0304|[aou]\u0308|[aou]\u0307|\u035f|ᵊ|\\/;

const isRespelling = (inner: string): boolean => {
  const s = inner.normalize('NFD');
  if (ONLY_IPA.test(s)) return false;
  return ONLY_RESPELLING.test(s) || (/[ˈˌə]/.test(s) && /[^\s-]-[ˈˌ]?[^\s-]/.test(s));
};

// What is stored. A text that is more than one transcription ("UK /…/ US
// /…/"), or none at all, is kept as it is: its words would be lost.
export const standardPronunciation = (value: unknown): string => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!/\p{L}/u.test(text) || /^(none|n\/a)$/i.test(text)) return '';
  if (/[\u0600-\u06ff]/.test(text)) return text;
  const marked = text.match(/^(?:\/([^/]+)\/|\[([^\][]+)\]|\\([^\\]+)\\)$/);
  let inner = (marked ? marked[1] || marked[2] || marked[3] : text.replace(/^\/|\/$/g, '')).trim();
  if (/[/[\]]/.test(inner)) return text;
  if (isRespelling(inner) || marked?.[3]) return `/${respellingToIpa(inner)}/`;
  if (!marked && /[\s,]/.test(inner) && !ONLY_IPA.test(inner) && !/[ˈˌə]/.test(inner)) return text;
  inner = inner.replace(/['’](?=\p{L})/gu, 'ˈ').replace(/(\p{L}):/gu, '$1ː');
  return `/${inner}/`;
};
