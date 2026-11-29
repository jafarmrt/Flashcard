import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampWords, handleUpdate, localDay, localHour, newLinkCode, pickTelegramCards, questionText, runDaily, startReview, userKey,
  type TgDeps, type TgLink,
} from '../server/telegram';
import { applyChanges, upgradeStore, type StoreData, type SyncChanges } from '../server/syncStore';

const NOW = new Date('2026-10-27T05:00:00Z'); // 08:30 in Tehran (+210 minutes)
const TEHRAN = 210;
const DAY = 86_400_000;

const card = (id: string, front: string, over: Record<string, unknown> = {}) => ({
  id, deckId: 'd', front, back: `meaning of ${front}`, repetition: 0, easinessFactor: 2.5, interval: 0,
  dueDate: NOW.toISOString(), createdAt: `2026-10-0${id.length}T00:00:00Z`, updatedAt: '2026-10-01T00:00:00Z', ...over,
});
const learned = (id: string, front: string, dueOffsetDays: number) =>
  card(id, front, { repetition: 2, interval: 5, stability: 5, difficulty: 5, lastReviewed: new Date(NOW.getTime() - 5 * DAY).toISOString(), dueDate: new Date(NOW.getTime() + dueOffsetDays * DAY).toISOString() });

// An in-memory store, account data and a Telegram that records what was sent.
const setup = (cards: any[]) => {
  const kv = new Map<string, any>();
  const { store } = upgradeStore(null, () => 'store-1');
  applyChanges(store, {
    cards,
    sources: [{ id: 's1', title: 'Test Book', updatedAt: 'x' }],
    occurrences: [{ id: 'o1', cardId: 'c1', sourceId: 's1', sentence: 'She was reluctant to leave.', updatedAt: 'x' }],
  } as SyncChanges);
  const data: { store: StoreData } = { store };
  const sent: { method: string; body: any }[] = [];
  const texts = new Map<string, string[]>(); // chapter id -> its sections
  let now = NOW;
  const deps: TgDeps = {
    get: async k => (kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : null),
    set: async (k, v) => { kv.set(k, JSON.parse(JSON.stringify(v))); },
    del: async k => { kv.delete(k); },
    keys: async prefix => Array.from(kv.keys()).filter(k => k.startsWith(prefix)),
    readData: async () => JSON.parse(JSON.stringify(data.store)),
    changeData: async (_u, make) => {
      const changes = make(data.store);
      if (!changes) return false;
      applyChanges(data.store, changes);
      return true;
    },
    api: async (method, body) => { sent.push({ method, body }); return {}; },
    botName: async () => 'LinguaTestBot',
    now: () => now,
    readChapter: async (_u, id) => texts.get(id) || null,
    appUrl: () => 'https://lingua.example',
  };
  return { kv, data, sent, deps, texts, setNow: (d: Date) => { now = d; } };
};

const lastMessage = (env: ReturnType<typeof setup>) => env.sent.filter(s => s.method === 'sendMessage').at(-1)!.body.text as string;

const link = async (env: ReturnType<typeof setup>, chatId = 42) => {
  const { code, link: url } = await newLinkCode(env.deps, 'Ann', TEHRAN);
  assert.equal(url, `https://t.me/LinguaTestBot?start=${code}`);
  await handleUpdate(env.deps, { message: { chat: { id: chatId }, text: `/start ${code}` } });
};

test('the day\'s words: due ones first, then new ones, then the soonest; 5 to 10 of them', () => {
  const cards = [learned('c9', 'later', 4), card('c22', 'fresh'), learned('c3', 'overdue', -3), learned('c4', 'today', 0), card('g', 'grammar', { kind: 'grammar' }), card('x', 'gone', { isDeleted: true })];
  assert.deepEqual(pickTelegramCards(cards, 5, NOW).map(c => c.front), ['overdue', 'today', 'fresh', 'later']);
  assert.equal(clampWords(2), 5);
  assert.equal(clampWords(30), 10);
  assert.equal(clampWords('x'), 7);
});

test('the user\'s own day and hour come from the device offset', () => {
  assert.equal(localDay(new Date('2026-10-27T21:00:00Z'), TEHRAN), '2026-10-28');
  assert.equal(localHour(NOW, TEHRAN), 8);
});

test('a question shows the word in its book sentence, in bold, with the book', () => {
  const text = questionText(card('c1', 'reluctant'), { sentence: 'She was reluctant <to> leave.', title: 'Test Book' }, 2, 7);
  assert.match(text, /<b>reluctant<\/b>/);
  assert.match(text, /She was <b>reluctant<\/b> &lt;to&gt; leave\./);
  assert.match(text, /— Test Book/);
  assert.match(text, /۲ از ۷/);
});

test('linking with a one-time code, then a review answered from the buttons reaches the account', async () => {
  const env = setup([card('c1', 'reluctant'), card('c22', 'house')]);
  await link(env);
  const state: TgLink = env.kv.get(userKey('ann'));
  assert.equal(state.chatId, 42);
  assert.equal(env.kv.get('tg:chat:42'), 'ann');
  assert.match(env.sent.at(-1)!.body.text, /وصل شدی/);
  assert.equal([...env.kv.keys()].filter(k => k.startsWith('tg:code:')).length, 0, 'the code is used up');

  assert.equal(await startReview(env.deps, 'ann', false), 'sent');
  const question = env.sent.at(-1)!;
  assert.match(question.body.text, /reluctant/);
  assert.match(question.body.text, /She was <b>reluctant<\/b> to leave\./);
  assert.equal(question.body.reply_markup.inline_keyboard[0][0].callback_data, 's:c1');
  assert.equal(await startReview(env.deps, 'ann', false), 'skipped', 'once a day');

  const message = { chat: { id: 42 }, message_id: 7 };
  await handleUpdate(env.deps, { callback_query: { id: 'q1', data: 's:c1', message } });
  const shown = env.sent.find(s => s.method === 'editMessageText')!;
  assert.match(shown.body.text, /meaning of reluctant/);
  const buttons = shown.body.reply_markup.inline_keyboard[0];
  assert.deepEqual(buttons.map((b: any) => b.callback_data), ['r:1:c1', 'r:2:c1', 'r:3:c1', 'r:4:c1']);
  assert.match(buttons[0].text, /دوباره · ۱۰ دقیقه/);

  await handleUpdate(env.deps, { callback_query: { id: 'q2', data: 'r:3:c1', message } });
  const stored = env.data.store.cards.find(c => c.id === 'c1')!;
  assert.equal(stored.repetition, 1);
  assert.ok(stored.interval >= 1);
  assert.equal(stored.updatedAt, NOW.toISOString());
  assert.equal(env.data.store.studyHistory.length, 1);
  assert.equal(env.data.store.studyHistory[0].date, '2026-10-27');
  assert.ok(stored._rev! > 0, 'a new rev: devices get it on their next sync');
  assert.match(lastMessage(env), /house/, 'the next card follows');

  // A second tap on the same rating does nothing.
  await handleUpdate(env.deps, { callback_query: { id: 'q3', data: 'r:3:c1', message } });
  assert.equal(env.data.store.studyHistory.length, 1);
  assert.match(env.sent.at(-1)!.body.text ?? '', /قبلاً/);
});

test('"Again" brings the card back once at the end of the day\'s list, then the review ends', async () => {
  const env = setup([card('c1', 'reluctant')]);
  await link(env);
  await startReview(env.deps, 'ann', true);
  const message = { chat: { id: 42 }, message_id: 1 };
  await handleUpdate(env.deps, { callback_query: { id: 'a', data: 'r:1:c1', message } });
  assert.match(lastMessage(env), /reluctant/, 'asked again');
  await handleUpdate(env.deps, { callback_query: { id: 'b', data: 'r:1:c1', message } });
  assert.match(lastMessage(env), /تمام شد: ۲ پاسخ/, 'not a third time');
  assert.equal(env.data.store.studyHistory.length, 2);
});

test('the daily run waits for the local hour, skips paused accounts, and ignores strangers', async () => {
  const env = setup([card('c1', 'reluctant')]);
  await link(env);
  env.setNow(new Date('2026-10-27T03:00:00Z')); // 06:30 in Tehran
  assert.equal(await runDaily(env.deps), 0);
  assert.equal(await runDaily(env.deps, true), 1, 'the once-a-day cron does not wait');

  await handleUpdate(env.deps, { message: { chat: { id: 42 }, text: '/stop' } });
  env.setNow(new Date(NOW.getTime() + DAY));
  assert.equal(await runDaily(env.deps), 0);

  const before = env.sent.length;
  await handleUpdate(env.deps, { callback_query: { id: 'z', data: 'r:3:c1', message: { chat: { id: 99 }, message_id: 1 } } });
  assert.equal(env.data.store.studyHistory.length, 0, 'another chat cannot rate this account\'s cards');
  assert.equal(env.sent.length, before + 1);
});

test('an expired or unknown code does not link', async () => {
  const env = setup([]);
  const { code } = await newLinkCode(env.deps, 'ann', 0);
  env.setNow(new Date(NOW.getTime() + 20 * 60_000));
  await handleUpdate(env.deps, { message: { chat: { id: 5 }, text: `/start ${code}` } });
  assert.equal(env.kv.get(userKey('ann')), undefined);
  assert.match(env.sent.at(-1)!.body.text, /معتبر نیست/);
});

// --- Back to the book ---

const SECTIONS = [
  'The keeper lit the lamp. He had lived alone for eleven years. The wind rattled the windows all night.',
  'One morning a small boat appeared on the horizon. The keeper watched it through his telescope. Nobody was expected until the end of the month.',
  'The stranger was a young surveyor.',
];
// A book of one chapter with three sections, the first one read.
const withBook = (env: ReturnType<typeof setup>, readToday = false) => {
  applyChanges(env.data.store, {
    sources: [{ id: 's1', title: 'The Lighthouse', kind: 'book', deckId: 'd', updatedAt: '2026-10-26T10:00:00Z', ...(readToday ? { reading: { '2026-10-27': { ms: 120000, words: 300, sections: 1 } } } : {}) }],
    chapters: [{ id: 'ch1', sourceId: 's1', title: 'The Lighthouse', order: 1, chunkCount: 3, wordCount: 60, completed: [0], updatedAt: '2026-10-26T10:00:00Z' }],
  } as SyncChanges);
  env.texts.set('ch1', SECTIONS);
};
const messages = (env: ReturnType<typeof setup>) => env.sent.filter(s => s.method === 'sendMessage').map(s => s.body);

test('the morning opens with the book: where we were, the next lines, a button to the page; then the words', async () => {
  const env = setup([card('c1', 'reluctant')]);
  await link(env);
  withBook(env);
  env.sent.length = 0;
  assert.equal(await runDaily(env.deps, true, 'morning'), 1);
  const [book, intro] = messages(env);
  assert.match(book.text, /The Lighthouse/);
  assert.match(book.text, /بخش ۲ از ۳/);
  assert.match(book.text, /کجا بودیم:<\/i> .*The wind rattled the windows all night\./);
  assert.match(book.text, /ادامه:<\/b> One morning a small boat appeared on the horizon\./);
  assert.equal(book.reply_markup.inline_keyboard[0][0].url, 'https://lingua.example/?read=1');
  assert.match(intro.text, /مرور امروز/);
  // Once a day.
  env.sent.length = 0;
  await runDaily(env.deps, true, 'morning');
  assert.equal(messages(env).length, 0);
});

test('the evening reminder comes only on a day without reading, once, and can be turned off', async () => {
  const env = setup([]);
  await link(env);
  withBook(env);
  env.sent.length = 0;
  assert.equal(await runDaily(env.deps, true, 'evening'), 1);
  assert.match(lastMessage(env), /امروز هنوز کتاب نخوانده‌ای/);
  assert.match(lastMessage(env), /One morning a small boat appeared/);
  assert.equal(await runDaily(env.deps, true, 'evening'), 0, 'once a day');

  const read = setup([]);
  await link(read);
  withBook(read, true);
  read.sent.length = 0;
  assert.equal(await runDaily(read.deps, true, 'evening'), 0, 'a section was read today');
  assert.equal(await runDaily(read.deps, true, 'morning'), 0, 'and the morning lines are not sent after reading either');

  const off = setup([]);
  await link(off);
  withBook(off);
  const state: TgLink = await off.deps.get(userKey('ann'));
  await off.deps.set(userKey('ann'), { ...state, nudge: false, reading: false });
  off.sent.length = 0;
  await runDaily(off.deps, true, 'evening');
  await runDaily(off.deps, true, 'morning');
  assert.equal(messages(off).length, 0);
});

test('a server that checks every few minutes sends each part at its local hour; /read asks for the book any time', async () => {
  const env = setup([]);
  await link(env);
  withBook(env);
  env.sent.length = 0;
  env.setNow(new Date('2026-10-27T03:00:00Z')); // 06:30 in Tehran
  await runDaily(env.deps);
  assert.equal(messages(env).length, 0);
  env.setNow(new Date('2026-10-27T05:00:00Z')); // 08:30
  await runDaily(env.deps);
  assert.equal(messages(env).length, 1, 'the book in the morning');
  env.setNow(new Date('2026-10-27T16:00:00Z')); // 19:30
  await runDaily(env.deps);
  assert.equal(messages(env).length, 2, 'the reminder in the evening');
  await handleUpdate(env.deps, { message: { chat: { id: 42 }, text: '/read' } });
  assert.match(lastMessage(env), /ادامه:/);
});

test('with no book in progress, nothing about reading is sent', async () => {
  const env = setup([]);
  await link(env);
  env.sent.length = 0;
  await runDaily(env.deps, true, 'morning');
  await runDaily(env.deps, true, 'evening');
  assert.equal(messages(env).length, 0);
});

test('a card reviewed in the app this morning keeps its schedule when Telegram rates it "Good"; due and new cards keep to the user\'s day and cap', async () => {
  // Reviewed in the app at 08:00 Tehran: next due in 5 days.
  const fresh: any = learned('c1', 'harbor', 5);
  const env = setup([fresh, card('c2', 'beacon'), card('c3', 'glimpse'), card('c4', 'shiver')]);
  // The app's daily cap: one new card left today (two already started).
  env.data.store.settings = { newCardsPerDay: 3, updatedAt: '2026-10-01T00:00:00Z' } as any;
  env.data.store.studyHistory.push({ uid: 'a', cardId: 'x1', date: '2026-10-27', rating: 'GOOD' } as any, { uid: 'b', cardId: 'x2', date: '2026-10-27', rating: 'GOOD' } as any);
  await link(env);
  await startReview(env.deps, 'ann', true);
  const queue: string[] = env.kv.get(userKey('ann')).queue;
  assert.deepEqual(queue.filter(id => id !== 'c1').length, 1, 'only one new card, as the app\'s cap allows');

  // Answer the not-due card when it comes up.
  const state: TgLink = env.kv.get(userKey('ann'));
  const message = { chat: { id: 42 }, message_id: 7 };
  for (const id of state.queue!) {
    await handleUpdate(env.deps, { callback_query: { id: `s-${id}`, data: `s:${id}`, message } });
    await handleUpdate(env.deps, { callback_query: { id: `r-${id}`, data: `r:3:${id}`, message } });
  }
  const after = env.data.store.cards.find(c => c.id === 'c1')!;
  assert.equal(after.dueDate, fresh.dueDate, 'not stretched again');
  assert.equal(after.stability, fresh.stability);
  const log = env.data.store.studyHistory.find((l: any) => l.cardId === 'c1') as any;
  assert.equal(log.source, 'telegram', 'the answer is still kept, with where it came from');
  assert.ok(log.at);

  // A card due at local midnight tomorrow (20:30 UTC today) is not due this morning in Tehran.
  const tomorrow = card('t1', 'dusk', { repetition: 2, interval: 3, stability: 3, difficulty: 5, dueDate: '2026-10-27T20:30:00Z' });
  assert.deepEqual(pickTelegramCards([tomorrow as any], 5, NOW, TEHRAN, 0).map(c => c.id), ['t1'], 'only as the day\'s extra word');
  assert.deepEqual(pickTelegramCards([tomorrow as any, learned('d1', 'due', -1) as any], 5, NOW, TEHRAN, 0).map(c => c.id), ['d1', 't1'], 'the due card first');
});
