import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIDED, HEARD, meetingsOf, meetingSummary, mergeMet, noteMeetings, UNAIDED } from '../services/meetings';
import { newOccurrence, placesByCard } from '../services/library';
import { mergeRow } from '../services/rowMerge';
import { applyChanges, upgradeStore } from '../server/syncStore';
import type { Meeting, Occurrence } from '../types';

const at = (s: string) => new Date(s);
const ch = (order: number) => ({ id: `b-c${order}`, sourceId: 'b', order });
const place = (cardId: string, order: number, chunk: number, day = '2026-12-01') =>
  newOccurrence({ id: cardId }, ch(order), chunk, `First ${cardId}.`, at(`${day}T00:00:00Z`));
const note = (rows: Occurrence[], ids: string[], order: number, chunk: number, how: Meeting = UNAIDED, sentence = 'Met again here.') =>
  noteMeetings(rows, ids.map(id => ({ card: { id }, sentence })), ch(order), chunk, () => how,
    ({ card, sentence: s }) => newOccurrence(card, ch(order), chunk, s, at('2026-12-25T00:00:00Z')), at('2026-12-25T00:00:00Z'));
const put = (rows: Occurrence[], changed: Occurrence[]) => [...rows.filter(o => !changed.some(c => c.id === o.id)), ...changed];

test('every section with the word counts, on one row for the book', () => {
  let rows = [place('w', 1, 0)];
  rows = put(rows, note(rows, ['w'], 1, 1));
  rows = put(rows, note(rows, ['w'], 1, 2, AIDED));
  rows = put(rows, note(rows, ['w'], 4, 0));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].met, { '1.1': UNAIDED, '1.2': AIDED, '4.0': UNAIDED });
  assert.deepEqual(meetingsOf(rows), { total: 3, read: 3, unaided: 2 });
  assert.equal(rows[0].sentence, 'First w.');
});

test('a word new to the book gets a row, and its first meeting counts', () => {
  const [row] = note([], ['w'], 2, 3);
  assert.equal(row.id, 'w@b-c2');
  assert.deepEqual(row.met, { '2.3': UNAIDED });
});

test('the section a card was made in is not one read without looking', () => {
  let rows = [place('w', 1, 5)];
  rows = put(rows, note(rows, ['w'], 1, 4)); // another section is noted first
  rows = put(rows, note(rows, ['w'], 1, 5));
  assert.deepEqual(rows[0].met, { '1.4': UNAIDED, '1.5': AIDED });
});

test('a look at the meaning stays when the section is finished or read again; reading replaces hearing', () => {
  let rows = [place('w', 1, 0)];
  rows = put(rows, note(rows, ['w'], 1, 1, AIDED));
  assert.equal(note(rows, ['w'], 1, 1).length, 0, 'nothing changes, nothing syncs');
  rows = put(rows, note(rows, ['w'], 1, 2, HEARD));
  assert.deepEqual(meetingsOf(rows), { total: 2, read: 1, unaided: 0 });
  rows = put(rows, note(rows, ['w'], 1, 2));
  assert.equal(rows[0].met!['1.2'], UNAIDED);
});

test('the newest other sentence is kept, and reaches the card\'s places', () => {
  let rows = [place('w', 1, 0)];
  rows = put(rows, note(rows, ['w'], 1, 1, UNAIDED, 'First w.'));
  assert.equal(rows[0].recent, undefined, 'the same sentence is not kept twice');
  rows = put(rows, note(rows, ['w'], 1, 2, UNAIDED, 'x'.repeat(400)));
  assert.equal(rows[0].recent, undefined, 'nor one too long to review with');
  rows = put(rows, note(rows, ['w'], 1, 3));
  assert.equal(rows[0].recent!.sentence, 'Met again here.');
  const source = { id: 'b', kind: 'book', title: 'B', deckId: 'd', createdAt: '', updatedAt: '' } as const;
  const [p] = placesByCard(rows, [source], []).get('w')!;
  assert.equal(p.recent, 'Met again here.');
  assert.equal(meetingsOf([p]).total, 3);
});

test('two devices\' sections are all kept, in either order', () => {
  const base = { ...place('w', 1, 0), met: { '1.1': UNAIDED } as Record<string, Meeting> };
  const phone: Occurrence = { ...base, met: { ...base.met, '1.2': AIDED }, recent: { sentence: 'Phone.', at: '2026-12-20T00:00:00Z' }, updatedAt: '2026-12-20T00:00:00Z' };
  const tablet: Occurrence = { ...base, met: { ...base.met, '1.2': UNAIDED, '1.3': UNAIDED }, recent: { sentence: 'Tablet.', at: '2026-12-21T00:00:00Z' }, updatedAt: '2026-12-21T00:00:00Z' };
  for (const [a, b] of [[phone, tablet], [tablet, phone]]) {
    const merged = mergeRow('occurrences', a, b) as unknown as Occurrence;
    assert.deepEqual(merged.met, { '1.1': UNAIDED, '1.2': AIDED, '1.3': UNAIDED });
    assert.equal(merged.recent!.sentence, 'Tablet.');
  }
  // A device with an app from before meetings does not wipe them.
  const old = { ...place('w', 1, 0), updatedAt: '2026-12-24T00:00:00Z' };
  assert.deepEqual((mergeRow('occurrences', phone, old) as unknown as Occurrence).met, phone.met);
  assert.deepEqual(mergeMet(undefined, { a: AIDED }), { a: AIDED });
});

test('the server keeps both devices\' meetings through a sync', () => {
  const { store } = upgradeStore(null, () => 's1');
  const one = { ...place('w', 1, 0), met: { '1.1': UNAIDED } };
  applyChanges(store, { occurrences: [one] });
  applyChanges(store, { occurrences: [{ ...one, met: { '1.2': HEARD } }] });
  assert.deepEqual(store.occurrences[0].met, { '1.1': UNAIDED, '1.2': HEARD });
});

test('the summary counts live cards, each section once', () => {
  const rows: Occurrence[] = [
    { ...place('a', 1, 0), met: { '1.0': UNAIDED, '1.1': UNAIDED } },
    { ...place('a', 2, 0), met: { '1.1': AIDED, '2.0': UNAIDED, '2.1': UNAIDED } },
    { ...place('b', 1, 0), met: { '1.0': HEARD } },
    { ...place('gone', 1, 0), met: { '1.0': UNAIDED } },
  ];
  assert.deepEqual(meetingSummary(rows, new Set(['a', 'b'])), { total: 5, read: 4, unaided: 3, atHome: 1 });
});
