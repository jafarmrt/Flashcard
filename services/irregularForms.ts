// File: /services/irregularForms.ts
// The irregular forms of a card's word: go, went, gone; child, children;
// good, better, best. They are facts of English, so the app knows them
// itself: nothing is stored on the card, asked from an AI or synced, and
// old cards show them too.

import type { Flashcard } from '../types';
import { parsePartOfSpeech, withoutObjects } from './cardFields.js';

export type IrregularForms =
  | { of: 'verb'; past: string; participle: string }
  | { of: 'noun'; plural: string }
  | { of: 'adjective'; comparative: string; superlative: string };

// base past participle
const VERBS = `
arise arose arisen|awake awoke awoken|be was/were been|bear bore borne|beat beat beaten|become became become|begin began begun
bend bent bent|bet bet bet|bind bound bound|bite bit bitten|bleed bled bled|blow blew blown|break broke broken|breed bred bred
bring brought brought|broadcast broadcast broadcast|build built built|burst burst burst|buy bought bought|cast cast cast
catch caught caught|choose chose chosen|cling clung clung|come came come|cost cost cost|creep crept crept|cut cut cut|deal dealt dealt
dig dug dug|do did done|draw drew drawn|drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feed fed fed|feel felt felt
fight fought fought|find found found|flee fled fled|fling flung flung|fly flew flown|forbid forbade forbidden|foresee foresaw foreseen
forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|get got got/gotten|give gave given|go went gone|grind ground ground
grow grew grown|have had had|hear heard heard|hide hid hidden|hit hit hit|hold held held|hurt hurt hurt|keep kept kept|kneel knelt knelt
know knew known|lay laid laid|lead led led|leave left left|lend lent lent|let let let|lie lay lain|lose lost lost|make made made
mean meant meant|meet met met|mislead misled misled|mistake mistook mistaken|misunderstand misunderstood misunderstood
overcome overcame overcome|overhear overheard overheard|oversee oversaw overseen|overtake overtook overtaken|overthrow overthrew overthrown
pay paid paid|put put put|quit quit quit|read read read|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said said|see saw seen
seek sought sought|sell sold sold|send sent sent|set set set|shake shook shaken|shed shed shed|shine shone shone|shoot shot shot
shrink shrank shrunk|shut shut shut|sing sang sung|sink sank sunk|sit sat sat|sleep slept slept|slide slid slid|sling slung slung
slit slit slit|speak spoke spoken|spend spent spent|spin spun spun|split split split|spread spread spread|spring sprang sprung
stand stood stood|steal stole stolen|stick stuck stuck|sting stung stung|stink stank stunk|stride strode stridden|strike struck struck
strive strove striven|swear swore sworn|sweep swept swept|swim swam swum|swing swung swung|take took taken|teach taught taught
tear tore torn|tell told told|think thought thought|throw threw thrown|thrust thrust thrust|tread trod trodden
undergo underwent undergone|understand understood understood|undertake undertook undertaken|undo undid undone|uphold upheld upheld
upset upset upset|wake woke woken|wear wore worn|weave wove woven|weep wept wept|win won won|wind wound wound|withdraw withdrew withdrawn
withhold withheld withheld|withstand withstood withstood|wring wrung wrung|write wrote written`;

const PLURALS = `
child children|man men|woman women|mouse mice|foot feet|tooth teeth|goose geese|ox oxen|person people|analysis analyses|basis bases
crisis crises|hypothesis hypotheses|thesis theses|oasis oases|diagnosis diagnoses|criterion criteria|phenomenon phenomena
life lives|wife wives|knife knives|leaf leaves|half halves|shelf shelves|wolf wolves|thief thieves|loaf loaves|calf calves|elf elves
self selves|sheep sheep|deer deer|fish fish|series series|species species|aircraft aircraft|stimulus stimuli|nucleus nuclei
bacterium bacteria|medium media|datum data|louse lice|die dice`;

const DEGREES = `good better best|bad worse worst|far further/farther furthest/farthest|little less least|many more most|much more most`;

const table = (text: string): Map<string, string[]> => new Map(
  text.trim().split(/[|\n]/).map(row => row.trim().split(' ')).map(([base, ...forms]) => [base, forms] as [string, string[]]),
);
const verbs = table(VERBS);
const plurals = table(PLURALS);
const degrees = table(DEGREES);

// Only for the part of speech the card teaches: "bear" the animal has no
// "bore". A card without one is taken for a verb first, the likeliest.
export const irregularForms = (card: Pick<Flashcard, 'front' | 'kind' | 'partOfSpeech'>): IrregularForms | null => {
  if (card.kind === 'grammar' || card.kind === 'idiom' || card.kind === 'expression' || card.kind === 'multiword') return null;
  const words = withoutObjects(card.front.trim().toLowerCase().replace(/^to /, '')).split(' ');
  const [head, ...rest] = words;
  const pos = parsePartOfSpeech(card.partOfSpeech);
  // "give up" goes by its verb; the other two only for single words.
  const verb = verbs.get(head);
  if (verb && (pos === 'verb' || !pos)) {
    const tail = rest.length ? ` ${rest.join(' ')}` : '';
    return { of: 'verb', past: verb[0] + tail, participle: verb[1] + tail };
  }
  if (rest.length) return null;
  const plural = plurals.get(head);
  if (plural && (pos === 'noun' || !pos)) return { of: 'noun', plural: plural[0] };
  const degree = degrees.get(head);
  if (degree && (!pos || pos === 'adjective' || pos === 'adverb' || pos === 'determiner')) return { of: 'adjective', comparative: degree[0], superlative: degree[1] };
  return null;
};
