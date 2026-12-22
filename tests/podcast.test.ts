import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPodcastPartPrompt, estimatedMinutes, generatePodcastEpisode, offlinePodcast, parsePodcastPart, sameOfflineEpisode,
  podcastSteps, RECALL_PAUSE_SECONDS, sectionStart, splitSpeech, type PodcastEpisode,
} from '../services/podcast';
import type { Flashcard, Occurrence } from '../types';

const NOW = new Date('2026-11-29T08:00:00Z');
const card = (id: string, front: string, back: string, extra: Partial<Flashcard> = {}): Flashcard => ({
  id, deckId: 'd', front, back, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
  repetition: 1, easinessFactor: 2.5, interval: 3, stability: 3, dueDate: '2026-11-28T00:00:00Z', ...extra,
});
const harbor = card('c1', 'harbor', 'بندر', { sourceSentence: 'The old harbor was quiet at dusk.' });
const beacon = card('c2', 'beacon', 'چراغ راهنما');
const words = [harbor, beacon].map(c => ({ cardId: c.id, word: c.front, meaningFa: c.back }));

test('the prompt asks for English only, in spoken style, with the words, their sense and the book sentence', () => {
  const prompt = buildPodcastPartPrompt({
    scenario: 'book', part: 0, minutes: 20, level: 'B2',
    words: [{ word: 'harbor', meaningFa: 'بندر', bookSentence: 'The old harbor was quiet at dusk.' }],
  });
  assert.match(prompt, /ENTIRELY in English/);
  assert.match(prompt, /level B2/);
  assert.match(prompt, /harbor — sense: بندر/);
  assert.match(prompt, /The old harbor was quiet at dusk\./);
  assert.match(prompt, /"title"/, 'the first part names the episode');
  assert.doesNotMatch(buildPodcastPartPrompt({ scenario: 'story', part: 1, minutes: 15, words: [] }), /"title"/);
  assert.match(buildPodcastPartPrompt({ scenario: 'dialogue', part: 0, minutes: 15, words: [] }), /A \(the host\) and B/);
});

test('a reply becomes segments: a recall is a question, a silence, the answer and the word; unknown words and junk are dropped', () => {
  const parsed = parsePodcastPart({
    title: '**Night at the Harbor**',
    segments: [
      { type: 'say', speaker: 'B', text: 'We came to the *harbor* at night. [music]' },
      { type: 'word', word: 'Harbor' },
      { type: 'word', word: 'lighthouse' },
      { type: 'recall', speaker: 'A', word: 'beacon', question: 'What guides ships at night?', answer: 'A beacon.' },
      { type: 'dance' }, null,
    ],
  }, words, false);
  assert.equal(parsed?.title, 'Night at the Harbor');
  assert.deepEqual(parsed?.segments, [
    { kind: 'say', speaker: 'A', text: 'We came to the harbor at night.' },
    { kind: 'word', cardId: 'c1' },
    { kind: 'say', speaker: 'A', text: 'What guides ships at night?' },
    { kind: 'pause', seconds: RECALL_PAUSE_SECONDS },
    { kind: 'say', speaker: 'A', text: 'A beacon.' },
    { kind: 'word', cardId: 'c2' },
  ]);
  assert.equal(parsePodcastPart({ segments: [{ type: 'say', speaker: 'B', text: 'Hi' }] }, words, true)?.segments[0].kind === 'say' && (parsePodcastPart({ segments: [{ type: 'say', speaker: 'B', text: 'Hi' }] }, words, true)!.segments[0] as any).speaker, 'B', 'B speaks only in a dialogue');
  assert.equal(parsePodcastPart({ segments: [{ type: 'word', word: 'harbor' }] }, words, false), null, 'nothing said: no part');
  assert.equal(parsePodcastPart('not json', words, false), null);
});

test('an episode is written in three parts, each told what came before; a failed part is left out', async () => {
  const prompts: string[] = [];
  let call = 0;
  const episode = await generatePodcastEpisode({
    scenario: 'story', minutes: 15, cards: [harbor, beacon], id: 'e1', now: NOW,
    generate: async prompt => {
      prompts.push(prompt);
      call++;
      if (call === 2) throw new Error('quota');
      return JSON.stringify({ title: 'Harbor Nights', segments: [{ type: 'say', speaker: 'A', text: `Part ${call} about the harbor.` }, { type: 'word', word: 'harbor' }] });
    },
  });
  assert.equal(prompts.length, 3);
  assert.match(prompts[2], /Part 1 about the harbor\./, 'the third part hears what the first said');
  assert.equal(episode?.title, 'Harbor Nights');
  assert.equal(episode?.byAi, true);
  assert.deepEqual(episode?.segments.filter(s => s.kind === 'section').map(s => (s as any).title), ['The story', 'Remember and retell']);
});

test('with no AI the episode is made from the cards, and plays', async () => {
  const reasons: string[] = [];
  const make = (cards: Flashcard[], id: string) => generatePodcastEpisode({
    scenario: 'coach', minutes: 15, cards, id, now: NOW,
    generate: async () => { throw new Error('no key'); },
    onFail: e => reasons.push((e as Error).message),
  });
  const episode = await make([harbor, beacon], 'e2');
  assert.equal(episode?.byAi, false);
  assert.deepEqual([...new Set(reasons)], ['no key']); // the screen says why
  // Trying again makes no second copy; other words are another episode.
  assert.equal(sameOfflineEpisode([episode!], (await make([beacon, harbor], 'e3'))!)?.id, 'e2');
  assert.equal(sameOfflineEpisode([episode!], (await make([beacon], 'e4'))!), undefined);
  assert.equal(sameOfflineEpisode([{ ...episode!, isDeleted: true }], (await make([harbor, beacon], 'e5'))!), undefined);
  const steps = podcastSteps(episode!, { persian: false });
  assert.ok(steps.some(s => s.text === 'You met it in this sentence: The old harbor was quiet at dusk.'));
  assert.ok(steps.some(s => s.kind === 'pause' && s.ms === RECALL_PAUSE_SECONDS * 1000));
  assert.equal(offlinePodcast([], undefined).filter(s => s.kind === 'word').length, 0);
});

test('steps: paragraphs in pieces of whole sentences, a word slowly, its Persian meaning only when it is on', () => {
  const episode: PodcastEpisode = {
    id: 'e', title: 't', scenario: 'story', minutes: 15, words, byAi: true, createdAt: '', updatedAt: '',
    segments: [
      { kind: 'section', title: 'One' },
      { kind: 'say', speaker: 'A', text: 'First sentence here. Second one.' },
      { kind: 'word', cardId: 'c1' },
      { kind: 'section', title: 'Two' },
      { kind: 'pause', seconds: 4 },
      { kind: 'word', cardId: 'gone' },
    ],
  };
  const english = podcastSteps(episode, { persian: false });
  assert.deepEqual(english.map(s => s.text ?? `(${s.ms})`), ['First sentence here. Second one.', 'harbor', '(4000)']);
  assert.equal(english[1].slow, true);
  const withPersian = podcastSteps(episode, { persian: true });
  assert.deepEqual(withPersian.filter(s => s.lang === 'fa-IR').map(s => s.text), ['بندر']);
  assert.deepEqual(withPersian.map(s => s.section), [0, 0, 0, 0, 1]);

  assert.deepEqual(splitSpeech('One two three. Four five. Six seven eight nine.', 5), ['One two three. Four five.', 'Six seven eight nine.']);
  assert.ok(estimatedMinutes(Array.from({ length: 140 }, () => ({ section: 0, kind: 'speak' as const, text: 'word' }))) >= 1);
});

test('«قبلی» goes to the start of the section, or the one before when already there; «بعدی» to the next', () => {
  const steps = [0, 0, 1, 1, 1, 2].map(section => ({ section, kind: 'pause' as const, ms: 1 }));
  assert.equal(sectionStart(steps, 3, -1), 2);
  assert.equal(sectionStart(steps, 2, -1), 0);
  assert.equal(sectionStart(steps, 0, -1), 0);
  assert.equal(sectionStart(steps, 3, 1), 5);
  assert.equal(sectionStart(steps, 5, 1), 6, 'after the last section: the end');
});

test('time: each step has a length, a time finds its step, and the clock reads as minutes and seconds', async () => {
  const { estimatedDurations, timelineOf, stepAtTime, clockOf } = await import('../services/podcast');
  const steps = [
    { section: 0, kind: 'speak' as const, text: 'one two three four five six seven' },
    { section: 0, kind: 'pause' as const, ms: 4000 },
    { section: 1, kind: 'speak' as const, text: 'harbor', slow: true },
  ];
  const d = estimatedDurations(steps);
  assert.equal(d[1], 4000);
  assert.ok(d[2] > estimatedDurations([{ section: 0, kind: 'speak', text: 'harbor' }])[0], 'a slow word takes longer');
  assert.ok(estimatedDurations(steps, 1.5)[0] < d[0], 'faster speech, shorter steps');
  const t = timelineOf([1000, 4000, 500]);
  assert.deepEqual(t, { starts: [0, 1000, 5000], total: 5500 });
  assert.deepEqual(stepAtTime(t, 0), { step: 0, offset: 0 });
  assert.deepEqual(stepAtTime(t, 2500), { step: 1, offset: 1500 });
  assert.deepEqual(stepAtTime(t, 99_000), { step: 2, offset: 499 }, 'past the end: the last step');
  assert.equal(clockOf(185_400), '3:05');
});

test('the transcript has each section and line once, starting at the step a tap should go to', async () => {
  const { transcriptOf } = await import('../services/podcast');
  const episode: PodcastEpisode = {
    id: 'e', title: 't', scenario: 'dialogue', minutes: 15, words, byAi: true, createdAt: '', updatedAt: '',
    segments: [
      { kind: 'section', title: 'The conversation' },
      { kind: 'say', speaker: 'A', text: 'Hello there. Welcome.' },
      { kind: 'word', cardId: 'c1' },
      { kind: 'say', speaker: 'B', text: 'Thanks!' },
      { kind: 'section', title: 'Quiz' },
      { kind: 'pause', seconds: 4 },
      { kind: 'word', cardId: 'c2' },
    ],
  };
  for (const persian of [false, true]) {
    const steps = podcastSteps(episode, { persian });
    const t = transcriptOf(episode, steps);
    assert.deepEqual(t.map(s => s.title), ['The conversation', 'Quiz']);
    const lines = t.flatMap(s => s.lines);
    for (const line of lines) {
      const step = steps[line.step];
      if (line.kind === 'say') assert.ok(line.text.startsWith(step.text!), `${persian}: a line starts where its step does`);
      if (line.kind === 'word') assert.equal(step.text, line.text);
      if (line.kind === 'pause') assert.equal(step.kind, 'pause');
    }
    assert.equal(lines.find(l => l.text === 'harbor')?.meaningFa, persian ? 'بندر' : undefined);
  }
});

test('pieces and silences are joined as 16-bit sound, and old episodes go with their script', async () => {
  const { joinPcm } = await import('../services/podcastAudio');
  const pcm = joinPcm([new Float32Array([0, 1, -1, 2]), 1], 1000);
  const samples = new Int16Array(pcm.buffer);
  assert.deepEqual(Array.from(samples), [0, 32767, -32768, 32767, 0], 'clipped, then one ms of silence at 1 kHz');

  const { olderThanKept, removedEpisode, liveEpisodes } = await import('../services/podcastStore');
  const ep = (id: string, createdAt: string, extra: Partial<PodcastEpisode> = {}): PodcastEpisode => ({
    id, title: id, scenario: 'story', minutes: 15, words, segments: [{ kind: 'say', speaker: 'A', text: 'x' }], byAi: true, createdAt, updatedAt: createdAt, ...extra,
  });
  const list = [ep('a', '2026-11-01'), ep('b', '2026-11-03'), ep('c', '2026-11-02'), ep('d', '2026-11-04', { isDeleted: true })];
  assert.deepEqual(olderThanKept(list, 2).map(e => e.id), ['a']);
  const gone = removedEpisode(list[0], '2026-11-29T00:00:00Z');
  assert.equal(gone.isDeleted, true);
  assert.deepEqual([gone.segments, gone.words], [[], []], 'no script left in the account');
  assert.deepEqual(liveEpisodes(list).map(e => e.id), ['b', 'c', 'a']);
});

test('podcast word source filters by theme, book occurrences, or deck, and replacement swaps without repeats', async () => {
  const { cardsForPodcastSource, nextPodcastReplacement, wordsForMinutes } = await import('../services/podcast');
  assert.equal(wordsForMinutes(15), 10);
  assert.equal(wordsForMinutes(20), 14);

  const a = card('a', 'harbor', 'بندر', { deckId: 'd1', themes: ['دریا'], stability: 1 });
  const b = card('b', 'beacon', 'چراغ راهنما', { deckId: 'd1', themes: ['دریا'], stability: 2 });
  const c = card('c', 'summit', 'قله', { deckId: 'd2', themes: ['کوهستان'], stability: 3 });
  const occs: Occurrence[] = [
    { id: 'o1', cardId: 'a', sourceId: 'book1', chapterId: 'ch1', chunk: 0, sentence: 'At the harbor.', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
    { id: 'o2', cardId: 'c', sourceId: 'book1', chapterId: 'ch1', chunk: 2, sentence: 'Near the summit.', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
  ];

  assert.deepEqual(cardsForPodcastSource([a, b, c], { kind: 'smart' }, occs).map(x => x.id), ['a', 'b', 'c']);
  assert.deepEqual(cardsForPodcastSource([a, b, c], { kind: 'theme', themeName: 'دریا' }, occs).map(x => x.id), ['a', 'b']);
  assert.deepEqual(cardsForPodcastSource([a, b, c], { kind: 'source', sourceId: 'book1' }, occs).map(x => x.id), ['a', 'c']);
  assert.deepEqual(cardsForPodcastSource([a, b, c], { kind: 'deck', deckId: 'd2' }, occs).map(x => x.id), ['c']);

  assert.equal(nextPodcastReplacement([a, b, c], [], new Set(['a']), new Set(['b']), NOW)?.id, 'c');
  assert.equal(nextPodcastReplacement([a, b, c], [], new Set(['a']), new Set(['b', 'c']), NOW)?.id, 'b', 'wraps around skipped words when exhausted');
});

