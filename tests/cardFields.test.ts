import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inferKind, isUnclear, parseCountability, parsePartOfSpeech, posLabel, standardCard, standardPartOfSpeech, standardPlan, tidyTerm } from '../services/cardFields';
import { exampleFields, examplesOf, examplesText, parseExamples, parseExamplesText } from '../services/examples';
import { irregularForms } from '../services/irregularForms';
import { convertToCSV, parseCollocations, parseCSV, parseExampleMeanings, parseKind, splitList } from '../services/csvService';
import { applyProposal, parseCardRefresh, proposalChanges } from '../services/cardRefresh';
import { fieldsToAsk, buildImprovePrompt } from '../services/cardImprove';
import { applyLeechHelp, parseExtras, withExtras } from '../services/cardExtras';
import { parseExtractedItems } from '../services/geminiService';
import { cardForTerm, indexCards } from '../services/cardLookup';
import { wordRoleOf } from '../services/wordThemes';
import { bookQuiz } from '../services/bookQuiz';
import type { Flashcard } from '../types';

const card = (over: Partial<Flashcard> = {}): Flashcard => ({
  id: 'c1', deckId: 'd', front: 'decide', back: 'تصمیم گرفتن', repetition: 0, easinessFactor: 2.5, interval: 0,
  dueDate: '', createdAt: '', ...over,
});

test('every way of writing a part of speech becomes one', () => {
  for (const [pos, ways] of Object.entries({
    noun: ['noun', 'n.', 'N.', 'n', 'Proper noun', 'noun (countable)', 'n. pl.', 'اسم'],
    verb: ['v.', 'V', 'vt.', 'vi', 'transitive verb', 'phrasal verb', 'phr. v.', 'modal verb', 'فعل'],
    adjective: ['adj', 'adj.', 'صفت'], adverb: ['adv.', 'قید'], pronoun: ['pron.'], preposition: ['prep.', 'حرف اضافه'],
    conjunction: ['conj.', 'حرف ربط'], determiner: ['definite article'], interjection: ['interj.'],
  })) for (const way of ways) assert.equal(parsePartOfSpeech(way), pos, way);
  for (const none of ['idiom', 'noun, verb', 'n./v.', '', undefined, null, 'constructor']) assert.equal(parsePartOfSpeech(none), undefined);
  assert.equal(standardPartOfSpeech('idiom'), '');
  assert.equal(standardPartOfSpeech('noun, verb'), 'noun, verb'); // kept for the user to decide
  assert.equal(posLabel('n.'), 'اسم');
  assert.equal(parseCountability('Uncountable'), 'uncountable');
  assert.equal(parseCountability('n/a'), undefined);
});

test('a term is tidied without losing what belongs to it', () => {
  assert.equal(tidyTerm(' Reluctant. '), 'Reluctant');
  assert.equal(tidyTerm('decide (something)', 'v.'), 'decide sth');
  assert.equal(tidyTerm('To  Decide', 'verb'), 'decide');
  assert.equal(tidyTerm('tell someone off', undefined, 'phrase'), 'tell sb off');
  assert.equal(tidyTerm('give up.', undefined, 'phrase'), 'give up');
  for (const same of ['to make matters worse', 'to be or not to be', 'something', 'the White House', 'a.m.', 'etc.', 'Mr.', 'no way!', 'French', 'color (US)']) assert.equal(tidyTerm(same), same);
});

test('the kind of a term is told from its words when nobody said', () => {
  assert.equal(inferKind('harbor', 'noun'), 'word');
  assert.equal(inferKind('decide sth', 'verb'), 'word');
  assert.equal(inferKind('give up'), 'phrase');
  assert.equal(inferKind('civil war', 'noun'), 'multiword');
  assert.equal(inferKind('in advance'), 'multiword');
  assert.equal(inferKind('spill the beans', 'idiom'), 'idiom');
  assert.equal(parseKind('Idiom'), 'idiom');
  assert.equal(parseKind('phrasal verb'), 'phrase');
});

test('a standard card is left as it is; making one twice changes nothing', () => {
  const plain = card({ partOfSpeech: 'verb' });
  assert.equal(standardCard(plain), plain);
  const grammar = card({ kind: 'grammar', partOfSpeech: 'grammar', front: 'to be going to' });
  assert.equal(standardCard(grammar), grammar);
  for (const front of ['give up (on)', 'to decide (sth).', 'civil war', 'Reluctant.', 'make sb. do sth', 'sb/sth']) {
    for (const partOfSpeech of ['n.', 'v.', 'idiom', 'slang', 'phrase', 'phrasal verb', 'noun, verb', 'collocation', '', undefined]) {
      for (const kind of [undefined, 'word', 'phrase', 'idiom'] as const) {
        const once = standardCard(card({ front, partOfSpeech, kind }));
        assert.equal(standardCard(once), once, `${front} ${partOfSpeech} ${kind}`);
      }
    }
  }
});

test('the report counts what would change and lists what the user must pick', () => {
  const plan = standardPlan([
    card({ id: '1', partOfSpeech: 'v.' }), card({ id: '2', front: 'harbor', partOfSpeech: 'n.' }), card({ id: '3', front: 'beacon', partOfSpeech: 'n.' }),
    card({ id: '4', front: 'glimpse', partOfSpeech: 'noun, verb' }), card({ id: '5', front: 'the White House', partOfSpeech: 'noun', kind: 'phrase' }),
    card({ id: '6', partOfSpeech: 'n.', isDeleted: true }), card({ id: '7', partOfSpeech: 'verb' }),
  ]);
  assert.equal(plan.cards, 4);
  assert.deepEqual(plan.partOfSpeech.map(c => [c.from, c.to, c.count]), [['n.', 'noun', 2], ['v.', 'verb', 1]]);
  assert.deepEqual(plan.kind.map(c => [c.from, c.to]), [['phrase', 'multiword']]);
  assert.deepEqual(plan.unclear.map(c => c.id), ['4']);
  assert.equal(isUnclear({ partOfSpeech: 'idiom' }), false);
});

test('quiz choices and theme roles no longer depend on the spelling', () => {
  const make = (id: string, front: string, partOfSpeech: string) => card({ id, front, back: `م ${front}`, partOfSpeech });
  const cards = [make('t', 'harbor', 'noun'), make('a', 'anchor', 'n.'), make('b', 'vessel', 'N.'), make('c', 'sailor', 'اسم'), ...['wander', 'shout', 'gather', 'borrow'].map(w => make(w, w, 'v.'))];
  for (let i = 0; i < 20; i++) {
    assert.deepEqual([...bookQuiz(cards, new Map(), { count: 1, only: new Set(['t']) })[0].options].sort(), ['anchor', 'harbor', 'sailor', 'vessel']);
  }
  for (const pos of ['v', 'vt.', 'V.', 'فعل']) assert.equal(wordRoleOf(card({ partOfSpeech: pos })), 'verbs');
  assert.equal(wordRoleOf(card({ front: 'give up' })), 'phrases');
});

test('a card written with the place of its object is found for the bare word', () => {
  const index = indexCards([card({ id: 'a', front: 'rely on sth' }), card({ id: 'b', front: 'decide (sth)', partOfSpeech: 'verb' }), card({ id: 'c', front: 'tell sb' }), card({ id: 'd', front: 'tell' })]);
  assert.equal(cardForTerm(index, 'rely on')?.id, 'a');
  assert.equal(cardForTerm(index, 'decided')?.id, 'b');
  assert.equal(cardForTerm(index, 'tell')?.id, 'd');
});

test('translations stay with their sentences', () => {
  const list = [{ text: 'He avoided it.', meaning: 'از آن دوری کرد.' }, { text: 'x = 2 is true.' }];
  assert.deepEqual(parseExamplesText(examplesText(list)), list);
  assert.deepEqual(examplesOf(exampleFields(list)), list);
  assert.deepEqual(exampleFields([{ text: 'a' }]), { exampleSentenceTarget: ['a'], exampleMeanings: undefined });
  assert.deepEqual(parseExamples(['One.', { text: 'Two.', meaning: 'دو' }, { meaning: 'no text' }]), [{ text: 'One.' }, { text: 'Two.', meaning: 'دو' }]);

  const old = card({ exampleSentenceTarget: ['Old.'], exampleMeanings: ['قدیمی'] });
  const proposal = { ...parseCardRefresh({ examples: ['New.'] }, old), origin: { by: 'ai' as const } };
  assert.deepEqual(proposalChanges(old, proposal).map(c => c.field), ['exampleSentenceTarget']);
  assert.deepEqual(examplesOf(applyProposal(old, proposal, ['exampleSentenceTarget'])), [{ text: 'New.' }]);

  const helped = applyLeechHelp(old, { why: '', mnemonic: '', example: 'Fresh.', exampleMeaning: 'تازه' });
  assert.deepEqual(examplesOf(helped), [{ text: 'Fresh.', meaning: 'تازه' }, { text: 'Old.', meaning: 'قدیمی' }]);
});

test('improving asks only for what a card can have', () => {
  const verb = card({ partOfSpeech: 'verb', exampleSentenceTarget: ['I decided.'] });
  assert.deepEqual(fieldsToAsk(verb, ['usage', 'countability', 'exampleMeanings'], 'empty'), ['usage', 'exampleMeanings']);
  assert.deepEqual(fieldsToAsk(card({ partOfSpeech: 'n.' }), ['countability', 'exampleMeanings'], 'empty'), ['countability']);
  assert.match(buildImprovePrompt([verb], ['exampleMeanings'], 'empty'), /example sentences: \["I decided\."\]/);
  assert.deepEqual(parseCardRefresh({ exampleMeanings: ['تصمیم گرفتم.'] }, verb).exampleMeanings, ['تصمیم گرفتم.']);
  assert.equal(parseCardRefresh({ exampleMeanings: ['a', 'b'] }, verb).exampleMeanings, undefined); // not one for each
});

test('usage and countability come from an AI reply and fill only empty parts', () => {
  const extras = parseExtras({ usage: ['depend on sth', 'depend', ''], countability: 'Both' }, 'depend');
  assert.deepEqual(extras, { usage: ['depend on sth'], countability: 'both' });
  assert.deepEqual(withExtras(card({ usage: ['mine'] }), extras).usage, ['mine']);
  const [item] = parseExtractedItems({ words: [{ front: 'Give up', back: 'x', partOfSpeech: 'phrasal verb', exampleSentenceTarget: [{ text: 'I gave up.', meaning: 'تسلیم شدم.' }] }] });
  assert.deepEqual([item.front, item.kind, item.partOfSpeech, item.exampleMeanings], ['give up', 'phrase', 'verb', ['تسلیم شدم.']]);
});

test('irregular forms fit the part of speech of the card', () => {
  assert.deepEqual(irregularForms({ front: 'go', partOfSpeech: 'v.' }), { of: 'verb', past: 'went', participle: 'gone' });
  assert.deepEqual(irregularForms({ front: 'give sth up', partOfSpeech: 'verb', kind: 'phrase' }), { of: 'verb', past: 'gave up', participle: 'given up' });
  assert.deepEqual(irregularForms({ front: 'child', partOfSpeech: 'noun' }), { of: 'noun', plural: 'children' });
  assert.equal(irregularForms({ front: 'bear', partOfSpeech: 'noun' }), null);
  assert.equal(irregularForms({ front: 'decide', partOfSpeech: 'verb' }), null);
  assert.equal(irregularForms({ front: 'break the ice', kind: 'idiom' }), null);
});

test('a CSV brings lists back whole, semicolons and gaps included', () => {
  const full = card({
    definition: ['large in size; great', 'second'], synonyms: [{ word: 'big', note: 'ساده; رایج' }], usage: ['decide on sth'], countability: 'both',
    exampleSentenceTarget: ['He came; he saw.', 'Two.'], exampleMeanings: ['', 'دو'],
  });
  const [row] = parseCSV(convertToCSV([full], []));
  assert.deepEqual(splitList(row.definition), full.definition);
  assert.deepEqual(splitList(row.exampleSentenceTarget), full.exampleSentenceTarget);
  assert.deepEqual(parseExampleMeanings(row.exampleMeanings), full.exampleMeanings);
  assert.deepEqual(splitList(row.synonyms), ['big = ساده; رایج']);
  assert.deepEqual(splitList(row.usage), full.usage);
  assert.deepEqual(parseCollocations('make a decision=تصمیم گرفتن'), [{ phrase: 'make a decision', meaning: 'تصمیم گرفتن' }]);
});
