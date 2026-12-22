import { test } from 'node:test';
import assert from 'node:assert/strict';
import { respellingToIpa, standardPronunciation } from '../services/ipa';
import { searchMatcher, tidyMeaning } from '../services/persianText';
import { parseStyle, splitStyle, styleText } from '../services/cardStyle';
import { standardCard, standardPlan } from '../services/cardFields';
import { EXTRA_FIELDS, extrasPromptLines, parseExtras, withExtras } from '../services/cardExtras';
import { parseCardRefresh, proposalChanges } from '../services/cardRefresh';
import { buildImprovePrompt, fieldsToAsk } from '../services/cardImprove';
import { convertToCSV, parseCSV } from '../services/csvService';
import { parseMerriamWebster } from '../server/dictionaries';
import type { Flashcard } from '../types';

const card = (over: Partial<Flashcard> = {}): Flashcard => ({
  id: 'c1', deckId: 'd', front: 'decide', back: 'تصمیم گرفتن', repetition: 0, easinessFactor: 2.5, interval: 0,
  dueDate: '', createdAt: '', ...over,
});

test('Merriam-Webster respellings are written in IPA', () => {
  for (const [mw, ipa] of [
    ['ri-ˈlək-tənt', 'rɪˈlʌk.tənt'], ['ˈbyü-tē', 'ˈbjuː.ti'], ['ˈchil-drən', 'ˈtʃɪl.drən'], ['ˈbərd', 'ˈbɜːrd'], ['ˈwȯ-tər', 'ˈwɔː.tɚ'],
    ['ˈt͟his', 'ˈðɪs'], ['ˈthiŋk', 'ˈθɪŋk'], ['ˈhau̇s', 'ˈhaʊs'], ['ˈgu̇d', 'ˈɡʊd'], ['ˈbȯi', 'ˈbɔɪ'], ['ˈvi-zhən', 'ˈvɪ.ʒən'], ['ˌin-də-ˈpen-dənt', 'ˌɪn.dəˈpɛn.dənt'],
    ['ˈjəj', 'ˈdʒʌdʒ'], ['ə-ˈbau̇t', 'əˈbaʊt'], ['ˈe-kə-ˌnä-mik, ˌē-kə-', 'ˈɛ.kəˌnɑː.mɪk'],
  ]) assert.equal(respellingToIpa(mw), ipa, mw);
  const entry = (pr: object) => parseMerriamWebster([{ hwi: { hw: 're*luc*tant', prs: [pr] }, meta: { id: 'reluctant' }, fl: 'adjective', shortdef: ['not willing'] }], 'reluctant', 'MW');
  assert.equal(entry({ mw: 'ri-ˈlək-tənt' })?.pronunciation, '/rɪˈlʌk.tənt/');
  assert.equal(entry({ mw: 'x', ipa: 'rɪˈlʌktənt' })?.pronunciation, '/rɪˈlʌktənt/');
  assert.equal(entry({})?.pronunciation, '');
});

test('a pronunciation is IPA between slashes; what is not one is kept', () => {
  for (const [from, to] of [
    ['rɪˈlʌktənt', '/rɪˈlʌktənt/'], ['[ˈwɜːrd]', '/ˈwɜːrd/'], ['/ˈwɜːrd/', '/ˈwɜːrd/'], [' /ˈwɜːrd / ', '/ˈwɜːrd/'], ['/ri-ˈlək-tənt/', '/rɪˈlʌk.tənt/'],
    ["/'bʌtə/", '/ˈbʌtə/'], ['/bi:t/', '/biːt/'], ['bed', '/bed/'], ['/ɡɪv ʌp/', '/ɡɪv ʌp/'], ['//', ''], ['', ''], ['-', ''],
    ['UK /ˈʃedjuːl/ US /ˈskedʒuːl/', 'UK /ˈʃedjuːl/ US /ˈskedʒuːl/'], ['ریلاکتنت', 'ریلاکتنت'], ['rhymes with hat', 'rhymes with hat'],
  ]) {
    assert.equal(standardPronunciation(from), to, from);
    assert.equal(standardPronunciation(to), to, `again: ${to}`);
  }
});

test('a Persian meaning gets one form and keeps its words', () => {
  for (const [from, to] of [
    ['كتابي', 'کتابی'], ['تصميم گرفتن.', 'تصمیم گرفتن'], ['بانک; ساحل', 'بانک، ساحل'], ['بانک ,ساحل؛کناره', 'بانک، ساحل، کناره'], ['بانک\nساحل', 'بانک، ساحل'],
    ['می رود', 'می‌رود'], ['نمی خواهم', 'نمی‌خواهم'], ['کتاب ها', 'کتاب‌ها'], ['ویژگی های خوب', 'ویژگی‌های خوب'], ['می‌\u200cرود', 'می‌رود'], ['خانه\u200c ', 'خانه'],
    ['وابسته به/از', 'وابسته به/از'], ['بزرگ / عظیم', 'بزرگ، عظیم'], ['جام می', 'جام می'], ['می و معشوق', 'می و معشوق'], ['۱,۰۰۰ تا', '۱,۰۰۰ تا'],
    ['اسم (n., v.)', 'اسم (n., v.)'], ['او رفت. دیگر نیامد.', 'او رفت. دیگر نیامد.'], ['و غیره...', 'و غیره...'], ['واقعاً؟', 'واقعاً؟'], ['bank, shore.', 'bank, shore.'], ['، بانک،', 'بانک'],
  ]) {
    assert.equal(tidyMeaning(from), to, from);
    assert.equal(tidyMeaning(to), to, `again: ${to}`);
  }
});

test('a search finds a meaning however either is typed', () => {
  for (const typed of ['می‌رود', 'می رود', 'میرود', 'مي‌رود', 'ميرود']) for (const stored of ['او می‌رود', 'او مي‌رود']) assert.ok(searchMatcher(typed)(stored), `${typed} in ${stored}`);
  assert.ok(searchMatcher('Give UP')('to give up'));
  assert.ok(searchMatcher('  ')('x'));
  assert.ok(searchMatcher('ان')('آن'));
  assert.ok(!searchMatcher('into')('in to'));
  assert.ok(!searchMatcher('کتاب')(undefined, 'دفتر'));
});

test('the style text becomes three choices; the rest stays as an explanation', () => {
  const split = (register: string, over: Partial<Flashcard> = {}) => { const { formality, variety, frequency, register: rest } = splitStyle({ register, ...over }); return [formality, variety, frequency, rest]; };
  assert.deepEqual(split('رسمی · بیشتر نوشتاری · کم‌کاربرد'), ['formal', undefined, 'low', 'بیشتر نوشتاری']);
  assert.deepEqual(split('محاوره اي، آمریکایی، پر کاربرد'), ['informal', 'american', 'high', undefined]);
  assert.deepEqual(split('خنثی (نوشتاری)'), ['neutral', undefined, undefined, 'نوشتاری']);
  assert.deepEqual(split('خنثی و رایج.'), ['neutral', undefined, 'medium', undefined]);
  assert.deepEqual(split('بریتانیایی و آمریکایی'), [undefined, 'both', undefined, undefined]);
  // Not decided for the user.
  assert.deepEqual(split('رسمی / خنثی · رایج'), [undefined, undefined, 'medium', 'رسمی · خنثی']);
  assert.deepEqual(split('رسمی', { formality: 'slang' }), ['slang', undefined, undefined, 'رسمی']);
  const free = { register: 'در نامه‌های اداری و حقوقی' };
  assert.equal(splitStyle(free), free);
  assert.equal(parseStyle('frequency', 'Rare'), 'low');
  assert.equal(parseStyle('variety', 'formal'), undefined);
  assert.equal(styleText({ formality: 'formal', variety: 'both', frequency: 'low', register: 'حقوقی' }), 'رسمی · کم‌کاربرد · حقوقی');
});

test('a card is standardized once, and the report shows each change', () => {
  const old = card({ id: 'a', back: 'تصميم گرفتن. ', pronunciation: 'di-ˈsīd', register: 'رسمی · رسمی · رایج' });
  const once = standardCard(old);
  assert.deepEqual([once.back, once.pronunciation, once.formality, once.frequency, 'register' in once], ['تصمیم گرفتن', '/dɪˈsaɪd/', 'formal', 'medium', false]);
  assert.equal(standardCard(once), once);
  const plan = standardPlan([old, card({ id: 'b', back: 'كتاب' }), card({ id: 'c' })]);
  assert.equal(plan.cards, 2);
  assert.deepEqual(plan.pronunciation, [{ term: 'decide', from: 'di-ˈsīd', to: '/dɪˈsaɪd/' }]);
  assert.equal(plan.meaning.length, 1);
  assert.equal(plan.letters, 1);
  assert.deepEqual(plan.style.map(s => s.to), ['رسمی · رایج']);
});

test('AI, improving and CSV carry the style choices', () => {
  for (const f of EXTRA_FIELDS) assert.match(extrasPromptLines(), new RegExp(`"${f}"`));
  assert.deepEqual(parseExtras({ formality: 'Formal', variety: 'both', frequency: 'low', register: '' }), { formality: 'formal', variety: 'both', frequency: 'low' });
  assert.deepEqual(parseExtras({ register: 'رسمی · کم‌کاربرد' }), { formality: 'formal', frequency: 'low' });
  assert.equal(withExtras(card({ formality: 'slang' }), { formality: 'formal', frequency: 'low' }).formality, 'slang');
  assert.deepEqual(fieldsToAsk(card({ formality: 'formal' }), ['formality', 'frequency'], 'empty'), ['frequency']);
  assert.match(buildImprovePrompt([card()], ['formality'], 'empty'), /"formality": "formal", "neutral"/);
  const proposal = { ...parseCardRefresh({ translation: 'تصمیم گرفتن.', pronunciation: 'dɪˈsaɪd', formality: 'formal' }, card()), origin: { by: 'ai' as const } };
  assert.deepEqual(proposalChanges(card({ pronunciation: '[dɪˈsaɪd]', back: 'تصميم گرفتن' }), proposal).map(c => [c.field, c.proposed]), [['formality', 'رسمی']]);
  const [row] = parseCSV(convertToCSV([card({ formality: 'formal', variety: 'both', frequency: 'low' })], []));
  assert.deepEqual([row.formality, row.variety, row.frequency], ['formal', 'both', 'low']);
});
