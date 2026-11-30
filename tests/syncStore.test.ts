import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { applyChanges, changesSince, upgradeStore, StoreData } from '../server/syncStore';
import { handleProxy, packUser, ProxyResponse, unpackUser } from '../server/api';
import { createSessionToken } from '../server/auth';
import { migrateTexts } from '../services/library';
import { checkPublicUrl, fetchPublicPage, isPrivateAddress } from '../server/pageFetch';
import { packChapter, unpackChapter } from '../server/chapterText';

let ids = 0;
const newId = () => `store-${++ids}`;
const T0 = '2026-10-01T10:00:00.000Z';
const T1 = '2026-10-02T10:00:00.000Z';
const T2 = '2026-10-03T10:00:00.000Z';

const card = (id: string, extra: object = {}) => ({
  id, deckId: 'd1', front: id, back: 'معنی', repetition: 0, easinessFactor: 2.5, interval: 0,
  dueDate: T0, createdAt: T0, updatedAt: T0, ...extra,
});

const fresh = (): StoreData => upgradeStore(null, newId).store;

test('a device gets only what changed since its last sync, never its own rows back', () => {
  const store = fresh();
  const echoA = applyChanges(store, { cards: [card('a'), card('b')] });
  const toA = changesSince(store, 0, echoA);
  assert.equal(toA.changes.cards, undefined, 'device A already has its cards');
  const revA = toA.rev;

  const toB = changesSince(store, 0, null);
  assert.deepEqual(toB.changes.cards?.map(c => c.id).sort(), ['a', 'b']);
  assert.ok(toB.changes.cards!.every(c => !('_rev' in c)), 'revs stay on the server');

  applyChanges(store, { cards: [card('a', { back: 'تازه', updatedAt: T1 })] });
  const later = changesSince(store, revA, null);
  assert.deepEqual(later.changes.cards?.map(c => [c.id, c.back]), [['a', 'تازه']]);
  assert.equal(changesSince(store, later.rev, null).changes.cards, undefined, 'nothing new after that');
});

test('an unchanged row sent again does not count as a change', () => {
  const store = fresh();
  applyChanges(store, { cards: [card('a')] });
  const rev = store.rev;
  applyChanges(store, { cards: [card('a')] });
  assert.equal(store.rev, rev);
});

test('the newer edit wins, deletes stick and finished sections add up', () => {
  const store = fresh();
  applyChanges(store, {
    cards: [card('a', { back: 'new', updatedAt: T2 })],
    chapters: [{ id: 'c1', sourceId: 's', order: 1, title: 'One', chunkCount: 5, wordCount: 900, completed: [0, 1], createdAt: T0, updatedAt: T1 }],
  });
  const echo = applyChanges(store, {
    cards: [card('a', { back: 'old', updatedAt: T1, isDeleted: true })],
    chapters: [{ id: 'c1', sourceId: 's', order: 1, title: 'One', chunkCount: 5, wordCount: 900, completed: [3], createdAt: T0, updatedAt: T0 }],
  });
  const a = store.cards.find(c => c.id === 'a')!;
  assert.equal(a.isDeleted, true, 'a delete sticks even under a newer edit');
  assert.equal(a.updatedAt, T2);
  assert.equal(a.back, '', 'and keeps nothing of the card');
  assert.deepEqual(store.chapters[0].completed, [0, 1, 3]);
  assert.ok(!echo.rows.has('cards:a'), 'the device gets the merged card back');
});

test('deleted rows stored before keep nothing, and go back to the devices emptied', () => {
  const store = fresh();
  applyChanges(store, {
    cards: [card('a', { back: 'سیب', notes: 'a long note' }), card('b', { back: 'به' })],
    notes: [{ id: 'n1', sourceId: 's', chapterId: 'c', chunk: 0, kind: 'comment', from: 0, to: 1, quote: 'two words', text: 'secret', createdAt: T0, updatedAt: T0 }],
  });
  // As an older server kept them: deleted, with everything in them.
  store.cards[0] = { ...store.cards[0], isDeleted: true, updatedAt: T1 };
  store.notes[0] = { ...store.notes[0], isDeleted: true, updatedAt: T1 };
  const before = store.rev;
  applyChanges(store, {});
  const a = store.cards.find(c => c.id === 'a')!;
  assert.deepEqual([a.back, a.notes, a.isDeleted, a.updatedAt], ['', undefined, true, T1]);
  assert.deepEqual([store.notes[0].text, store.notes[0].quote], ['', '']);
  assert.equal(store.cards.find(c => c.id === 'b')!.back, 'به', 'a live card is left alone');
  const sent = changesSince(store, before, null);
  assert.deepEqual(sent.changes.cards?.map(c => [c.id, c.back]), [['a', '']]);
  assert.equal(store.rev, before + 2);
  applyChanges(store, {});
  assert.equal(store.rev, before + 2, 'once');
});

test('the first download comes in pages', () => {
  const store = fresh();
  applyChanges(store, { cards: Array.from({ length: 7 }, (_, i) => card(`c${i}`)) });
  const seen: string[] = [];
  let since = 0;
  for (let round = 0; round < 10; round++) {
    const page = changesSince(store, since, null, 3);
    seen.push(...(page.changes.cards || []).map(c => c.id));
    since = page.rev;
    if (!page.more) break;
  }
  assert.equal(seen.length, 7);
  assert.equal(new Set(seen).size, 7);
});

test('study logs are kept once per review, whichever device sends them', () => {
  const store = fresh();
  applyChanges(store, { studyHistory: [{ id: 1, uid: 'u1', cardId: 'a', date: '2026-10-01', rating: 'GOOD' }] });
  applyChanges(store, { studyHistory: [{ id: 7, uid: 'u1', cardId: 'a', date: '2026-10-01', rating: 'GOOD' }, { uid: 'u2', cardId: 'a', date: '2026-10-02', rating: 'HARD' }] });
  assert.equal(store.studyHistory.length, 2);
  assert.ok(store.studyHistory.every(l => l.id === undefined), 'device-local ids are dropped');
});

test('sound data stays on the device that made it', () => {
  const store = fresh();
  applyChanges(store, { cards: [card('a', { audioSrc: 'data:audio/mpeg;base64,AAAA' }), card('b', { audioSrc: 'https://api.dictionaryapi.dev/media/b.mp3' })] });
  assert.equal(store.cards.find(c => c.id === 'a')!.audioSrc, undefined);
  assert.equal(store.cards.find(c => c.id === 'b')!.audioSrc, 'https://api.dictionaryapi.dev/media/b.mp3');
});

const legacyText = {
  id: 'text-1', title: 'The Gift', deckName: 'The Gift', createdAt: T0, updatedAt: T1, completed: [0],
  chunks: ['She decided to leave early. The wind was cold.', 'He took off his coat and sat down.'],
};
const legacyDecks = [{ id: 'd1', name: 'The Gift' }];
const legacyCards = [
  card('k1', { front: 'decide', sourceSentence: 'She decided to leave early.' }),
  card('k2', { front: 'take off' }),
  card('k3', { front: 'unrelated' }),
];

test('old texts move into the library the same way on the server and in the browser', () => {
  const { store, chapterTexts } = upgradeStore({
    decks: legacyDecks, cards: [...legacyCards, card('k4', { audioSrc: 'data:audio/mpeg;base64,AAAA' })],
    studyHistory: [{ id: 3, cardId: 'k1', date: '2026-10-01', rating: 'GOOD' }],
    userProfile: { id: 1, xp: 40, level: 1, lastStreakCheck: '' }, userAchievements: [], texts: [legacyText],
  }, newId);

  assert.equal(store.version, 2);
  assert.equal((store as any).texts, undefined, 'the chunks leave the account record');
  assert.deepEqual(store.sources.map(s => [s.id, s.kind, s.deckId]), [['text-1', 'text', 'd1']]);
  assert.deepEqual(store.chapters.map(c => [c.id, c.completed, c.chunkCount]), [['text-1-c1', [0], 2]]);
  assert.deepEqual(chapterTexts, [{ id: 'text-1-c1', sourceId: 'text-1', chunks: legacyText.chunks }]);
  assert.deepEqual(store.occurrences.map(o => [o.cardId, o.chunk, o.sentence]).sort(), [
    ['k1', 0, 'She decided to leave early.'],
    ['k2', 1, 'He took off his coat and sat down.'],
  ]);
  assert.equal(store.cards.find(c => c.id === 'k4')!.audioSrc, undefined);
  assert.equal(new Set([...store.cards, ...store.occurrences, ...store.studyHistory].map(r => r._rev)).size,
    store.cards.length + store.occurrences.length + store.studyHistory.length, 'every row has its own rev');

  const browser = migrateTexts([legacyText as any], legacyDecks as any, legacyCards as any);
  const strip = (rows: any[]) => rows.map(({ _rev, ...r }) => r);
  assert.deepEqual(strip(store.sources), browser.sources);
  assert.deepEqual(strip(store.chapters), browser.chapters);
  assert.deepEqual(strip(store.occurrences).sort((a, b) => a.id.localeCompare(b.id)), [...browser.occurrences].sort((a, b) => a.id.localeCompare(b.id)));
});

// --- Through the API ---

const setupServer = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-sync-'));
  process.env.DATA_DIR = dir;
  process.env.SESSION_SECRET = 's'.repeat(40);
  delete process.env.KV_REST_API_URL;
  delete process.env.ALLOW_REGISTRATION;
  return dir;
};

const call = async (body: object, user?: string) => {
  const out: { status: number; body: any } = { status: 0, body: null };
  const res: ProxyResponse = {
    status(code) { out.status = code; return res; },
    json(b) { out.body = b; return b; },
    send(b) { out.body = b; return b; },
    setHeader() { return undefined; },
  };
  const headers: Record<string, string> = {};
  if (user) headers.cookie = `lc_session=${createSessionToken(user, process.env.SESSION_SECRET!)}`;
  await (handleProxy as any)({ body, headers }, res);
  return out;
};

test('two devices sync through the server, and chapter texts travel apart', async () => {
  setupServer();
  assert.equal((await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' })).status, 201);

  const a1 = await call({ action: 'sync', since: 0, changes: { cards: [card('x1')], sources: [{ id: 's1', kind: 'book', title: 'Emma', deckId: 'd1', createdAt: T0, updatedAt: T0 }] } }, 'jafar');
  assert.equal(a1.status, 200);
  assert.equal(a1.body.reset, false);
  assert.equal(a1.body.changes.cards, undefined);

  assert.equal((await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['Emma Woodhouse, handsome, clever, and rich.'] }, 'jafar')).status, 200);

  const b1 = await call({ action: 'sync', since: 0, changes: {} }, 'jafar');
  assert.deepEqual(b1.body.changes.cards.map((c: any) => c.id), ['x1']);
  assert.deepEqual(b1.body.changes.sources.map((s: any) => s.title), ['Emma']);
  assert.equal(b1.body.storeId, a1.body.storeId);

  const text = await call({ action: 'chapter-get', id: 's1-c1' }, 'jafar');
  assert.deepEqual(text.body.chunks, ['Emma Woodhouse, handsome, clever, and rich.']);
  assert.equal((await call({ action: 'chapter-get', id: 'nope-c1' }, 'jafar')).status, 404);

  // A device that knew another database starts over.
  const stale = await call({ action: 'sync', since: 3, storeId: 'another-db', changes: {} }, 'jafar');
  assert.equal(stale.body.reset, true);
  assert.deepEqual(stale.body.changes.cards.map((c: any) => c.id), ['x1']);

  // The app from before the library is told to reload.
  assert.equal((await call({ action: 'sync-merge', data: {} }, 'jafar')).status, 409);
  assert.equal((await call({ action: 'sync', since: 0 })).status, 401, 'signed-out devices get nothing');
});

test('an account saved before the library is upgraded on its first sync', async () => {
  const dir = setupServer();
  fs.writeFileSync(path.join(dir, '.data_store.json'), JSON.stringify({
    'user:old': { username: 'old', password: 'x', data: { decks: legacyDecks, cards: legacyCards, studyHistory: [], userProfile: null, userAchievements: [], texts: [legacyText] } },
  }));
  const res = await call({ action: 'sync', since: 0, changes: {} }, 'old');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.changes.sources.map((s: any) => s.id), ['text-1']);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, '.data_store.json'), 'utf-8'));
  assert.equal(typeof saved['user:old'].gz, 'string', 'saved again gzipped');
  assert.equal(unpackUser(saved['user:old']).data.version, 2);
  assert.deepEqual(unpackChapter(saved['chapter:old:text-1-c1']).chunks, legacyText.chunks);
  assert.equal(saved['chapter:old:text-1-c1'].chunks, undefined, 'kept compressed');
  assert.equal((await call({ action: 'chapter-get', id: 'text-1-c1' }, 'old')).body.chunks.length, 2);
});

test('the "I know it" list syncs between devices, and a store saved before it gets the table', async () => {
  const { store } = upgradeStore({ ...upgradeStore(null, newId).store, knownWords: undefined }, newId);
  assert.deepEqual(store.knownWords, []);

  setupServer();
  assert.equal((await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' })).status, 201);
  const row = { id: 'k1', term: 'take into account', createdAt: T0, updatedAt: T0 };
  assert.equal((await call({ action: 'sync', since: 0, changes: { knownWords: [row] } }, 'jafar')).status, 200);
  const other = await call({ action: 'sync', since: 0, changes: {} }, 'jafar');
  assert.deepEqual(other.body.changes.knownWords, [row]);

  // Taken off the list on one device: gone everywhere, and a new row for
  // the same term (added again later) lives.
  const removed = { ...row, isDeleted: true, updatedAt: T1 };
  await call({ action: 'sync', since: other.body.rev, changes: { knownWords: [removed, { ...row, id: 'k2', createdAt: T2, updatedAt: T2 }] } }, 'jafar');
  const later = await call({ action: 'sync', since: 0, changes: { knownWords: [row] } }, 'jafar');
  const byId = Object.fromEntries(later.body.changes.knownWords.map((k: any) => [k.id, k]));
  assert.equal(byId.k1.isDeleted, true, 'an old copy cannot bring it back');
  assert.equal(byId.k2.isDeleted, undefined);
});

test('chapter texts are kept compressed, and older plain ones are still read', async () => {
  const chunks = Array.from({ length: 5 }, (_, i) => `Section ${i}. ${'It is a truth universally acknowledged. '.repeat(60)}`);
  const packed = packChapter({ id: 'c', sourceId: 's', chunks });
  assert.ok(packed.gz!.length < JSON.stringify(chunks).length / 5, 'much smaller');
  assert.deepEqual(unpackChapter(packed), { id: 'c', sourceId: 's', chunks });
  assert.deepEqual(unpackChapter({ id: 'c', sourceId: 's', chunks: ['plain'] }).chunks, ['plain']);

  const dir = setupServer();
  await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' });
  assert.equal((await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks }, 'jafar')).status, 200);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, '.data_store.json'), 'utf-8'));
  assert.equal(typeof saved['chapter:jafar:s1-c1'].gz, 'string');
  assert.deepEqual((await call({ action: 'chapter-get', id: 's1-c1' }, 'jafar')).body.chunks, chunks);
});

test('a deleted chapter takes its text off the server; texts left from before go when the usage is looked at', async () => {
  const dir = setupServer();
  await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' });
  const chapter = (id: string, extra = {}) => ({ id, sourceId: 's1', order: 1, title: 'One', chunkCount: 1, wordCount: 3, completed: [], createdAt: T0, updatedAt: T0, ...extra });
  const first = await call({ action: 'sync', since: 0, changes: { chapters: [chapter('s1-c1'), chapter('s1-c2')] } }, 'jafar');
  await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['One.'] }, 'jafar');
  await call({ action: 'chapter-put', id: 's1-c2', sourceId: 's1', chunks: ['Two.'] }, 'jafar');
  const stored = () => Object.keys(JSON.parse(fs.readFileSync(path.join(dir, '.data_store.json'), 'utf-8'))).filter(k => k.startsWith('chapter:'));
  assert.deepEqual(stored().sort(), ['chapter:jafar:s1-c1', 'chapter:jafar:s1-c2']);

  await call({ action: 'sync', since: first.body.rev, storeId: first.body.storeId, changes: { chapters: [chapter('s1-c1', { isDeleted: true, updatedAt: '2026-10-16T11:00:00.000Z' })] } }, 'jafar');
  assert.deepEqual(stored(), ['chapter:jafar:s1-c2']);

  // A text left behind by a chapter deleted before this was done.
  await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['One.'] }, 'jafar');
  const usage = await call({ action: 'storage-usage' }, 'jafar');
  assert.equal(usage.body.removedTexts, 1);
  assert.equal(usage.body.chapters, 1);
  assert.deepEqual(stored(), ['chapter:jafar:s1-c2']);
});

test('the account is stored gzipped, and a sync with nothing new is answered from a small mark', async () => {
  const dir = setupServer();
  await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' });
  const first = await call({ action: 'sync', since: 0, changes: { cards: [card('a', { back: 'سیب' })] } }, 'jafar');
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, '.data_store.json'), 'utf-8'));
  assert.equal(saved()['user:jafar'].data, undefined, 'not as plain JSON');
  assert.equal(unpackUser(saved()['user:jafar']).data.cards[0].back, 'سیب');
  assert.equal(saved()['syncrev:jafar'], `${first.body.storeId}:${first.body.rev}`);

  const quiet = await call({ action: 'sync', since: first.body.rev, storeId: first.body.storeId, changes: {} }, 'jafar');
  assert.deepEqual(quiet.body, { storeId: first.body.storeId, reset: false, changes: {}, rev: first.body.rev, more: false });
  assert.equal((await call({ action: 'auth-session' }, 'jafar')).body.username, 'jafar');

  // Another device changed something: the mark moves, and a device behind it gets the change.
  const other = await call({ action: 'sync', since: first.body.rev, storeId: first.body.storeId, changes: { cards: [card('b')] } }, 'jafar');
  const behind = await call({ action: 'sync', since: first.body.rev, storeId: first.body.storeId, changes: {} }, 'jafar');
  assert.deepEqual(behind.body.changes.cards.map((c: any) => c.id), ['b']);
  assert.equal(saved()['syncrev:jafar'], `${other.body.storeId}:${other.body.rev}`);
});

test('on Redis a quiet sync reads only two small keys; a suspended storage gets a plain answer', async () => {
  setupServer();
  const kv = new Map<string, string>();
  const { store } = upgradeStore(null, () => 'store-1');
  applyChanges(store, { cards: [card('a', { back: 'سیب' })] });
  kv.set('user:jafar', JSON.stringify(packUser({ username: 'jafar', password: 'x', data: store })));
  kv.set('syncrev:jafar', JSON.stringify(`store-1:${store.rev}`));
  const commands: string[] = [];
  let suspended = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    if (suspended) return new Response(JSON.stringify({ error: 'database suspended' }), { status: 400 });
    const [cmd, key, value, ...rest] = JSON.parse(init.body);
    commands.push(`${cmd} ${key}`);
    let result: unknown = null;
    if (cmd === 'GET') result = kv.get(key) ?? null;
    else if (cmd === 'EXISTS') result = kv.has(key) ? 1 : 0;
    else if (cmd === 'DEL') { result = kv.delete(key) ? 1 : 0; }
    else if (cmd === 'SET') {
      if (rest.includes('NX') && kv.has(key)) result = null;
      else { kv.set(key, value); result = 'OK'; }
    } else if (cmd === 'EVAL') { kv.delete(String(rest[1] ?? value)); result = 1; }
    return new Response(JSON.stringify({ result }));
  }) as typeof fetch;
  process.env.KV_REST_API_URL = 'https://kv.example/';
  process.env.KV_REST_API_TOKEN = 't';
  try {
    const quiet = await call({ action: 'sync', since: store.rev, storeId: 'store-1', changes: {} }, 'jafar');
    assert.deepEqual(quiet.body.changes, {});
    assert.deepEqual(commands, ['GET session:jafar', 'GET syncrev:jafar'], 'the record is not read');
    commands.length = 0;
    assert.equal((await call({ action: 'auth-session' }, 'jafar')).body.username, 'jafar');
    assert.deepEqual(commands, ['GET session:jafar', 'EXISTS user:jafar'], 'nor to check the account exists');

    suspended = true;
    const down = await call({ action: 'auth-session' }, 'jafar');
    assert.equal(down.status, 503);
    assert.equal(down.body.code, 'STORAGE_UNAVAILABLE');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
});

test('an edited text replaces the old one on the server, and a late older edit does not undo it', async () => {
  setupServer();
  await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' });
  await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['Original text.'] }, 'jafar');
  await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['Second edit.'], editedAt: '2026-10-16T10:00:02.000Z' }, 'jafar');
  const late = await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['First edit, sent late.'], editedAt: '2026-10-16T10:00:01.000Z' }, 'jafar');
  assert.equal(late.status, 200);
  const got = (await call({ action: 'chapter-get', id: 's1-c1' }, 'jafar')).body;
  assert.deepEqual([got.chunks, got.editedAt], [['Second edit.'], '2026-10-16T10:00:02.000Z']);
  await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['No date: an old app.'] }, 'jafar');
  assert.deepEqual((await call({ action: 'chapter-get', id: 's1-c1' }, 'jafar')).body.chunks, ['Second edit.'], 'an undated copy does not undo an edit');
});

test('notes and kept translations sync between devices, a deleted one stays deleted', async () => {
  setupServer();
  await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' });
  const n = { id: 'n1', sourceId: 's1', chapterId: 's1-c1', chunk: 0, kind: 'comment', from: 1, to: 2, quote: 'two words', text: 'یادداشت', createdAt: T0, updatedAt: T0 };
  const laptop = await call({ action: 'sync', since: 0, changes: { notes: [n] } }, 'jafar');
  assert.equal(laptop.status, 200);
  const phone = await call({ action: 'sync', since: 0, changes: {} }, 'jafar');
  assert.deepEqual(phone.body.changes.notes.map((x: any) => [x.id, x.text]), [['n1', 'یادداشت']]);
  await call({ action: 'sync', since: phone.body.rev, storeId: phone.body.storeId, changes: { notes: [{ ...n, isDeleted: true, updatedAt: '2026-10-16T11:00:00.000Z' }] } }, 'jafar');
  const later = await call({ action: 'sync', since: laptop.body.rev, storeId: laptop.body.storeId, changes: { notes: [{ ...n, text: 'old edit', updatedAt: '2026-10-16T10:30:00.000Z' }] } }, 'jafar');
  assert.equal(later.body.changes.notes[0].isDeleted, true, 'an older edit does not bring it back');
});

test('only public web pages are fetched for articles', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.5', '172.20.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '100.100.1.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['93.184.216.34', '192.0.78.9', '2606:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);

  // IPv4 hidden inside IPv6, in every way the URL parser can write it.
  for (const ip of [
    '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::ffff:10.0.0.1', '0:0:0:0:0:ffff:7f00:0001', '::7f00:1', '::127.0.0.1', '::',
    '::ffff:0:7f00:1', '64:ff9b::7f00:1', '64:ff9b::10.0.0.1', '64:ff9b:1::5', '2002:7f00:1::', '2002:c0a8:105::1',
    'fec0::1', 'fe80::1%eth0', 'ff02::1', '100::1', '2001:0:4136:e378::1', '2001:db8::1', 'not-an-ip', '1::2::3',
  ]) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['::ffff:5db8:d822', '64:ff9b::5db8:d822', '2002:5db8:d822::1', '2a00:1450:4001::200e']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }

  const lookup = async (host: string) => (host === 'inside.example' ? ['10.0.0.5'] : ['93.184.216.34']);
  await assert.rejects(checkPublicUrl('http://[::ffff:127.0.0.1]/', lookup), /public internet/);
  await assert.rejects(checkPublicUrl('http://[::ffff:169.254.169.254]/latest/meta-data', lookup), /public internet/);
  await assert.rejects(checkPublicUrl('http://inside.example/a', lookup), /public internet/);
  await assert.rejects(checkPublicUrl('file:///etc/passwd', lookup), /http and https/);
  await assert.rejects(checkPublicUrl('http://site.example:8080/', lookup), /standard web ports/);

  // A redirect to a private address is not followed.
  const redirecting = (async () => new Response(null, { status: 302, headers: { location: 'http://inside.example/secret' } })) as typeof fetch;
  await assert.rejects(fetchPublicPage('https://site.example/post', redirecting, lookup), /public internet/);

  const page = (async () => new Response('<html><body><p>Hi</p></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } })) as typeof fetch;
  assert.deepEqual(await fetchPublicPage('https://site.example/post', page, lookup), { url: 'https://site.example/post', html: '<html><body><p>Hi</p></body></html>' });
});

test('the usage page reads the sizes kept on the server, from a file or in one Redis request', async () => {
  setupServer();
  await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' });
  await call({ action: 'sync', since: 0, changes: { chapters: [{ id: 's1-c1', sourceId: 's1', order: 1, title: 'One', chunkCount: 1, wordCount: 7, completed: [], createdAt: T0, updatedAt: T0 }] } }, 'jafar');
  await call({ action: 'chapter-put', id: 's1-c1', sourceId: 's1', chunks: ['Emma Woodhouse, handsome, clever, and rich.'] }, 'jafar');
  const file = await call({ action: 'storage-usage' }, 'jafar');
  assert.equal(file.status, 200);
  assert.equal(file.body.backend, 'file');
  assert.equal(file.body.chapters, 1);
  assert.ok(file.body.recordBytes > 0 && file.body.chapterBytes > 0);

  // Redis: the record is read once, then every size comes in one pipeline request.
  const user = { username: 'jafar', data: { chapters: [{ id: 'a' }, { id: 'b' }, { id: 'bad id!' }, { id: 'c', isDeleted: true }] } };
  const requests: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    requests.push(String(url));
    const body = JSON.parse(init.body);
    if (String(url).endsWith('/pipeline')) return new Response(JSON.stringify(body.map((_: unknown, i: number) => ({ result: (i + 1) * 100 }))));
    return new Response(JSON.stringify({ result: JSON.stringify(user) }));
  }) as typeof fetch;
  process.env.KV_REST_API_URL = 'https://kv.example/';
  process.env.KV_REST_API_TOKEN = 't';
  try {
    const kv = await call({ action: 'storage-usage' }, 'jafar');
    assert.equal(kv.status, 200);
    const { parts, ...sizes } = kv.body;
    assert.deepEqual(sizes, { backend: 'redis', recordBytes: 100, chapters: 2, chapterBytes: 500, removedTexts: 1, translationEmail: false });
    assert.deepEqual(parts, [{ name: 'chapters', bytes: 68, rows: 4, deleted: 1 }], "the record's parts come from the same read");
    assert.deepEqual(requests, ['https://kv.example', 'https://kv.example/pipeline', 'https://kv.example'], 'then the deleted chapter\'s text is removed');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
  }
});

test('pronunciation tries sync between devices, and a store saved before them gets the table', async () => {
  const { store } = upgradeStore({ ...upgradeStore(null, newId).store, speechAttempts: undefined }, newId);
  assert.deepEqual(store.speechAttempts, []);

  setupServer();
  assert.equal((await call({ action: 'auth-register', username: 'jafar', password: 'long-enough-password' })).status, 201);
  const attempt = {
    id: 's1', cardId: 'c1', target: 'think', kind: 'word', score: 55, feedback: 'خوب بود', createdAt: T0, updatedAt: T0,
    issues: [{ sound: 'th-voiceless', word: 'think', detail: 'th را مثل ت گفتی' }],
  };
  assert.equal((await call({ action: 'sync', since: 0, changes: { speechAttempts: [attempt] } }, 'jafar')).status, 200);
  const other = await call({ action: 'sync', since: 0, changes: {} }, 'jafar');
  assert.deepEqual(other.body.changes.speechAttempts, [attempt]);
});

test('an edit stamped ahead of the server clock is brought back to it, so a fast clock does not win every conflict', () => {
  const store = fresh();
  const now = Date.parse(T1);
  const echo = applyChanges(store, { cards: [card('a', { updatedAt: '2027-01-01T00:00:00.000Z' })] }, now);
  assert.equal(store.cards[0].updatedAt, new Date(now).toISOString());
  assert.equal(echo.rows.has('cards:a'), false, 'sent back to the device with the corrected time');
  applyChanges(store, { cards: [card('b', { updatedAt: new Date(now + 60_000).toISOString() })] }, now);
  assert.equal(store.cards[1].updatedAt, new Date(now + 60_000).toISOString(), 'a minute ahead is within the slack');
});

test('"sign out everywhere" ends every session made before it; a new sign-in works', async () => {
  setupServer();
  await call({ action: 'auth-register', username: 'mina', password: 'long-enough-password' });
  assert.equal((await call({ action: 'sync', since: 0 }, 'mina')).status, 200);
  assert.equal((await call({ action: 'auth-logout', everywhere: true }, 'mina')).status, 200);
  assert.equal((await call({ action: 'sync', since: 0 }, 'mina')).status, 401, 'an old cookie no longer opens the account');
  assert.equal((await call({ action: 'gemini-generate', prompt: 'hi' }, 'mina')).status, 401, 'AI generation is revoked too');
  assert.equal((await call({ action: 'fetch-page', url: 'https://example.com' }, 'mina')).status, 401, 'page fetching is revoked too');
  assert.deepEqual((await call({ action: 'auth-session' }, 'mina')).body, { username: null });
  const cookies: string[] = [];
  const res: ProxyResponse = { status() { return res; }, json(b) { return b; }, send(b) { return b; }, setHeader(_n: string, v: any) { cookies.push(String(v)); return undefined; } };
  await (handleProxy as any)({ body: { action: 'auth-login', username: 'mina', password: 'long-enough-password' }, headers: {} }, res);
  const token = decodeURIComponent(/lc_session=([^;]+)/.exec(cookies[0])![1]);
  const out: { status: number } = { status: 0 };
  const res2: ProxyResponse = { status(c) { out.status = c; return res2; }, json(b) { return b; }, send(b) { return b; }, setHeader() { return undefined; } };
  await (handleProxy as any)({ body: { action: 'sync', since: 0 }, headers: { cookie: `lc_session=${token}` } }, res2);
  assert.equal(out.status, 200, 'a sign-in after it carries the new version');
});

test('failed sign-ins are counted per account in the store, whatever the address', async () => {
  setupServer();
  await call({ action: 'auth-register', username: 'reza', password: 'long-enough-password' });
  let last = 0;
  for (let i = 0; i < 21; i++) {
    const out: { status: number } = { status: 0 };
    const res: ProxyResponse = { status(c) { out.status = c; return res; }, json(b) { return b; }, send(b) { return b; }, setHeader() { return undefined; } };
    await (handleProxy as any)({ body: { action: 'auth-login', username: 'reza', password: 'wrong-password-1' }, headers: { 'x-forwarded-for': `10.0.0.${i}` }, socket: { remoteAddress: `10.0.0.${i}` } }, res);
    last = out.status;
  }
  assert.equal(last, 429);
});

test('an edit that loses on the server goes back to the device that sent it, even when the server copy did not change', () => {
  const store = fresh();
  applyChanges(store, { cards: [card('a', { back: 'phone', updatedAt: T2 })] });
  const since = store.rev;
  // A device with a slow clock reviews the card it pulled at T2 and stamps T1.
  const echo = applyChanges(store, { cards: [card('a', { back: 'laptop', updatedAt: T1 })] });
  assert.equal(store.cards[0].back, 'phone', 'the newer edit is kept');
  const back = changesSince(store, since, echo);
  assert.equal(back.changes.cards?.[0]?.back, 'phone', 'the device is told what the server kept');
});

test('a failed sign-in with a name that has no account leaves nothing in the store, and an overlong one is refused', async () => {
  const dir = setupServer();
  await call({ action: 'auth-register', username: 'sara', password: 'long-enough-password' });
  const file = path.join(dir, '.data_store.json');
  const before = fs.readFileSync(file, 'utf-8');
  for (let i = 0; i < 3; i++) {
    const out: { status: number } = { status: 0 };
    const res: ProxyResponse = { status(c) { out.status = c; return res; }, json(b) { return b; }, send(b) { return b; }, setHeader() { return undefined; } };
    await (handleProxy as any)({ body: { action: 'auth-login', username: `nobody-${i}`, password: 'wrong-password-1' }, headers: {}, socket: { remoteAddress: '10.1.0.1' } }, res);
    assert.equal(out.status, 401);
  }
  assert.equal(fs.readFileSync(file, 'utf-8'), before, 'no key per made-up name');
  const long = await call({ action: 'auth-login', username: 'x'.repeat(5000), password: 'wrong-password-1' });
  assert.equal(long.status, 400);
});

const loginAs = async (username: string, password: string, ip: string, cookie?: string) => {
  const out: { status: number; cookies: string[] } = { status: 0, cookies: [] };
  const res: ProxyResponse = {
    status(c) { out.status = c; return res; }, json(b) { return b; }, send(b) { return b; },
    setHeader(name, value) { if (name === 'Set-Cookie') out.cookies = ([] as string[]).concat(value as any); return undefined; },
  };
  await (handleProxy as any)({ body: { action: 'auth-login', username, password }, headers: { 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}) }, socket: { remoteAddress: ip } }, res);
  return out;
};

test('a locked account still lets a browser that signed in before sign in with the right password, and only that one', async () => {
  setupServer();
  await call({ action: 'auth-register', username: 'mina', password: 'long-enough-password' });
  const first = await loginAs('mina', 'long-enough-password', '10.2.0.1');
  const device = first.cookies.find(c => c.startsWith('lc_device='))!.split(';')[0];
  assert.ok(device, 'a successful sign-in marks the browser');

  // Someone guesses from many addresses, all at once.
  await Promise.all(Array.from({ length: 25 }, (_, i) => loginAs('mina', `wrong-password-${i}`, `10.3.0.${i}`)));
  assert.equal((await loginAs('mina', 'long-enough-password', '10.4.0.1')).status, 429, 'a new browser is held by the lock');
  assert.equal((await loginAs('mina', 'long-enough-password', '10.4.0.2', device)).status, 200, "the owner's browser signs in");
  assert.equal((await loginAs('mina', 'wrong-password-x', '10.4.0.3', device)).status, 401, 'the mark is not a password');
});

test('the usage page learns what the account record is made of, largest first, with deleted rows', async () => {
  const { recordBreakdown } = await import('../server/syncStore');
  const store = fresh();
  applyChanges(store, { cards: [card('a'), card('b', { isDeleted: true })] });
  applyChanges(store, { studyHistory: Array.from({ length: 50 }, (_, i) => ({ cardId: 'a', date: `2026-10-${String(i % 28 + 1).padStart(2, '0')}`, rating: 'GOOD', uid: `u${i}` })) } as any);
  const parts = recordBreakdown(store as any);
  assert.equal(parts[0].name, 'studyHistory');
  assert.equal(parts[0].rows, 50);
  const cards = parts.find(p => p.name === 'cards')!;
  assert.equal(cards.rows, 2);
  assert.equal(cards.deleted, 1);
  assert.ok(parts.every((p, i) => i === 0 || parts[i - 1].bytes >= p.bytes));
});
