import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardForTerm, indexCards, matchCard } from '../services/cardLookup';
import { cardIndex, cardsInText, findCard } from '../services/library';
import { baseGuesses, fitsPartOfSpeech, isFormOf, sureForms } from '../services/lemma';
import { knownMatch } from '../services/knownWords';
import type { Flashcard } from '../types';
import { itemMarks, masteryMarks } from '../services/readerMarks';
import { readerSection } from '../services/readerText';

const card = (front: string, partOfSpeech?: string): Flashcard => ({
  id: front, deckId: 'd', front, back: '؟', ...(partOfSpeech ? { partOfSpeech } : {}),
  repetition: 0, easinessFactor: 2.5, interval: 0, dueDate: '2026-11-29T00:00:00Z', createdAt: '2026-11-01T00:00:00Z',
});

test('a word finds its card through a base form only when the ending fits the card', () => {
  const index = indexCards([card('decide', 'v.'), card('grind', 'verb'), card('even', 'adj.'), card('see', 'verb'), card('seed', 'noun'),
    card('new', 'adjective'), card('quick', 'adj'), card('ear', 'n.'), card('fee', 'noun'), card('walk'), card('go', 'v.')]);
  assert.deepEqual(matchCard(index, 'decided'), { card: index.get('decide'), exact: false, sure: true });
  assert.deepEqual(matchCard(index, 'decide'), { card: index.get('decide'), exact: true, sure: true });
  assert.equal(matchCard(index, 'ground')?.sure, false, '"the ground" is mostly not "grind": offered, not shown');
  assert.equal(cardForTerm(index, 'ground'), undefined);
  assert.equal(matchCard(index, 'evening'), undefined, 'evening is not even + ing');
  assert.equal(cardForTerm(index, 'seed')?.id, 'seed', 'its own card');
  assert.equal(matchCard(indexCards([card('see', 'verb')]), 'seed'), undefined, 'see has no past "seed"');
  assert.equal(cardForTerm(index, 'seeds')?.id, 'seed');
  assert.equal(cardForTerm(index, 'news'), undefined, 'an adjective takes no -s');
  assert.equal(cardForTerm(index, 'quickly')?.id, 'quick');
  assert.equal(cardForTerm(index, 'early'), undefined);
  assert.equal(cardForTerm(index, 'feed'), undefined, 'a noun takes no -ed');
  assert.equal(cardForTerm(index, 'walked')?.id, 'walk', 'a card without a part of speech lets a regular ending stand');
  assert.equal(cardForTerm(index, 'went')?.id, 'go');
  assert.equal(cardForTerm(index, 'take into account'), undefined, 'a phrase is matched whole');
});

test('a sure guess is preferred over one that is not', () => {
  // "leaves": the plural of leaf is not sure (it is as often "she leaves").
  const index = indexCards([card('leaf', 'noun'), card('leave', 'verb')]);
  assert.equal(cardForTerm(index, 'leaves')?.id, 'leave');
  assert.equal(matchCard(indexCards([card('leaf', 'noun')]), 'leaves')?.sure, false);
});

test('saving, highlighting and the known list use the same rule', () => {
  const index = cardIndex([card('grind', 'verb'), card('decide', 'verb')]);
  assert.equal(findCard('ground', index), undefined, 'a saved "ground" is a card of its own');
  assert.equal(findCard('decided', index)?.id, 'decide');

  const text = 'He fell to the ground in the evening. She decided to go.';
  const found = cardsInText(text, [card('grind', 'verb'), card('even', 'adj'), card('fall', 'verb'), card('decide', 'verb'), card('take into account', 'idiom')]);
  assert.deepEqual(found.map(f => f.card.front), ['fall', 'decide']);
  assert.equal(found[1].sentence, 'She decided to go.');

  assert.ok(isFormOf('decided', 'decide'));
  assert.ok(!isFormOf('evening', 'even'));
  assert.equal(knownMatch('evening', new Set(['even'])), undefined);
  assert.equal(knownMatch('carried out', new Set(['carry out'])), 'carry out');
  assert.ok(sureForms('stopped').includes('stop'));
});

test('parts of speech as cards write them', () => {
  for (const pos of ['v.', 'verb', 'phrasal verb', 'noun, verb', 'فعل']) assert.ok(fitsPartOfSpeech('verb', pos), pos);
  for (const pos of ['n.', 'adj.', 'adverb', 'pronoun', 'اسم']) assert.ok(!fitsPartOfSpeech('verb', pos), pos);
  for (const pos of [undefined, '', 'idiom', 'expression']) assert.ok(fitsPartOfSpeech('verb', pos), String(pos));
  assert.ok(!fitsPartOfSpeech('noun', 'pronoun'), 'pronoun is not noun');
  assert.ok(baseGuesses('happily').some(g => g.form === 'happy' && g.role === 'adj'));
});

test('the reader marks each word with its card\'s mastery and its list item by the same rule', () => {
  const section = readerSection('He fell to the ground and took it into account. She decided.');
  const word = (t: string) => section.words.find(w => w.text === t)!.i;
  const cards = [card('grind', 'verb'), card('fall', 'verb'), card('take into account', 'idiom'), card('decide', 'verb')];
  const marks = masteryMarks(section, cards, indexCards(cards), new Set(['decide']));
  assert.equal(marks[word('fell')], 'new');
  assert.equal(marks[word('ground')], undefined, 'not the grind card');
  assert.equal(marks[word('took')], 'new');
  assert.equal(marks[word('account')], 'new', 'every word of the phrase');
  assert.equal(marks[word('decided')], undefined, 'on the "I know it" list');

  const items = [{ uid: 'u1', key: 'fall', front: 'fall', forms: [] }, { uid: 'u2', key: 'grind', front: 'grind', forms: [] }];
  const at = itemMarks(section, items);
  assert.equal(at[word('fell')], 'u1');
  assert.equal(at[word('ground')], undefined);
});
