import { countRows, expect, openTab, register, test, watchErrors } from './helpers';
import type { Page } from '@playwright/test';

// Cards as older versions saved them, each field in its source's own way.
const OLD = [
  { front: 'choose', back: 'انتخاب کردن', partOfSpeech: 'v.', usage: ['choose sth', 'choose to do sth'], exampleSentenceTarget: ['She chose the red one.'], exampleMeanings: ['آن قرمز را انتخاب کرد.'] },
  { front: 'harbor', back: 'بندر گاه ها ; لنگرگاه.', partOfSpeech: 'n.', pronunciation: 'ˈhär-bər', register: 'رسمی · بیشتر نوشتاری · کم‌کاربرد' },
  { front: 'civil war', back: 'جنگ داخلي', partOfSpeech: 'noun', kind: 'phrase' },
  { front: 'decide (sth)', back: 'تصمیم گرفتن', partOfSpeech: 'V.' },
  { front: 'glimpse', back: 'نگاه گذرا', partOfSpeech: 'noun, verb' },
];

async function seed(page: Page) {
  const status = await page.evaluate(async rows => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const cards = rows.map((r, i) => ({ id: `old-${i}`, deckId: 'old-deck', createdAt: past, updatedAt: past, repetition: 1, easinessFactor: 2.5, interval: 2, stability: 2, dueDate: past, ...r }));
    const res = await fetch('/api/proxy', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync', since: 0, changes: { decks: [{ id: 'old-deck', name: 'Old', createdAt: past, updatedAt: past }], cards } }),
    });
    return res.status;
  }, OLD);
  expect(status).toBe(200);
  await page.reload();
  await expect(page.getByText(/سلام/)).toBeVisible();
  await expect.poll(() => countRows(page, 'flashcards')).toBe(OLD.length);
}

const stored = (page: Page) => page.evaluate(() => new Promise<Record<string, any>>((resolve, reject) => {
  const open = indexedDB.open('LinguaCardsDB');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const req = open.result.transaction('flashcards').objectStore('flashcards').getAll();
    req.onsuccess = () => { open.result.close(); resolve(Object.fromEntries(req.result.map((c: any) => [c.id, c]))); };
  };
}));

test('old cards are changed only from the report, after a backup, and keep their schedule', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  await seed(page);
  const before = await stored(page);
  expect(before['old-1'].partOfSpeech).toBe('n.');

  await openTab(page, 'واژه‌ها');
  await page.getByRole('button', { name: /همهٔ .* کارت/ }).first().tap();
  await page.getByRole('button', { name: 'دیدن گزارش' }).tap();
  const report = page.getByRole('dialog', { name: 'یکدست کردن کارت‌ها' });
  await expect(report.getByText('۴ کارت', { exact: true })).toBeVisible();
  await expect(report.getByText('decide sth')).toBeVisible();
  await report.getByLabel('نقش دستوری glimpse').selectOption('noun');
  await expect(report.getByText('/ˈhɑːr.bɚ/')).toBeVisible();
  await expect(report.getByText('رسمی · کم‌کاربرد · بیشتر نوشتاری')).toBeVisible();
  if (process.env.SHOTS) { await report.getByText('تلفظ').scrollIntoViewIfNeeded(); await report.getByText('سبک و کاربرد').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/report.png` }); }
  const download = page.waitForEvent('download');
  await report.getByRole('button', { name: 'پشتیبان بگیر و یکدست کن' }).tap();
  expect((await download).suggestedFilename()).toContain('backup');
  await expect(report).toBeHidden();
  await expect(page.getByRole('button', { name: 'دیدن گزارش' })).toHaveCount(0);

  const after = await stored(page);
  expect(Object.values(after).map((c: any) => c.partOfSpeech)).toEqual(['verb', 'noun', 'noun', 'verb', 'noun']);
  expect(after['old-2'].kind).toBe('multiword');
  expect(after['old-2'].back).toBe('جنگ داخلی');
  expect(after['old-1']).toMatchObject({ back: 'بندر گاه‌ها، لنگرگاه', pronunciation: '/ˈhɑːr.bɚ/', formality: 'formal', frequency: 'low', register: 'بیشتر نوشتاری' });
  expect(after['old-3'].front).toBe('decide sth');
  for (const id of Object.keys(before)) expect([after[id].dueDate, after[id].stability]).toEqual([before[id].dueDate, before[id].stability]);

  // The list filters by the new choices and finds a meaning however it is typed.
  const card = (front: string) => page.getByRole('button', { name: `ویرایش ${front}` });
  await page.getByLabel('سبک', { exact: true }).selectOption('formality:formal');
  await expect(card('harbor')).toBeVisible();
  await expect(card('civil war')).toHaveCount(0);
  await page.getByLabel('سبک', { exact: true }).selectOption('all');
  await page.getByLabel('جست‌وجوی کارت‌ها').fill('بندر گاه ها');
  await expect(card('harbor')).toBeVisible();
  await expect(card('civil war')).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/list.png` });
  // Each filter is wide enough to read at phone size.
  expect((await page.getByLabel('سبک', { exact: true }).boundingBox())!.width).toBeGreaterThan(120);
  await card('harbor').tap();
  await expect(page.getByLabel('رسمی یا محاوره‌ای')).toHaveValue('formal');
  await page.getByLabel('بریتانیایی یا آمریکایی').selectOption('british');
  if (process.env.SHOTS) { await page.getByLabel('توضیح سبک').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/style.png` }); }
  await page.getByRole('button', { name: 'ذخیرهٔ کارت' }).tap();
  await expect.poll(async () => (await stored(page))['old-1'].variety).toBe('british');
  expect(errors).toEqual([]);
});

test('a review shows forms, usage and an example\'s translation; the form edits them', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  await seed(page);
  await openTab(page, 'واژه‌ها');
  await page.getByRole('button', { name: /همهٔ .* کارت/ }).first().tap();
  await page.getByRole('button', { name: /ویرایش.*choose/ }).first().tap();
  await expect(page.getByLabel('نقش دستوری')).toHaveValue('verb');
  await expect(page.getByLabel('الگوی کاربرد')).toHaveValue('choose sth\nchoose to do sth');
  await expect(page.getByLabel('جملهٔ مثال')).toHaveValue('She chose the red one. = آن قرمز را انتخاب کرد.');
  await page.getByLabel('الگوی کاربرد').fill('choose between A and B');
  if (process.env.SHOTS) { await page.getByLabel('الگوی کاربرد').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/form.png` }); }
  await page.getByRole('button', { name: 'ذخیرهٔ کارت' }).tap();
  await expect.poll(async () => (await stored(page))['old-0'].usage).toEqual(['choose between A and B']);
  expect((await stored(page))['old-0'].partOfSpeech).toBe('verb');

  await openTab(page, 'امروز');
  await page.getByRole('button', { name: /شروع مرور/ }).tap();
  for (let i = 0; i < OLD.length; i++) {
    await page.getByRole('button', { name: /نمایش پاسخ/ }).tap();
    if (await page.getByText('choose between A and B').count()) break;
    await page.getByRole('button', { name: /^خوب/ }).tap();
  }
  await expect(page.locator('bdi', { hasText: /^chose$/ })).toBeVisible();
  await expect(page.getByText('chosen', { exact: true })).toBeVisible();
  await expect(page.getByText('آن قرمز را انتخاب کرد.')).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/review.png`, fullPage: true });
  await page.getByRole('button', { name: 'ترجمه', exact: true }).tap();
  await expect(page.getByText('آن قرمز را انتخاب کرد.')).toBeVisible();
  expect(errors).toEqual([]);
});
