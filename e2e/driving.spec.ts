import type { Page } from '@playwright/test';
import { expect, expectOnScreen, meetings, openTab, register, seedDueCards, test, watchErrors } from './helpers';

const SENTENCES = [
  'The old harbor was quiet at dusk.',
  'A small boat drifted past the beacon.',
  'The sailors watched the water shiver under the wind.',
  'Nobody spoke for a long time.',
  'Then the bell rang twice.',
];

// The device's speech is replaced: each sentence "takes" 250 ms and is recorded.
const fakeSpeech = (page: Page) => page.addInitScript(() => {
    const spoken: string[] = [];
    (window as any).__spoken = spoken;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fake = {
      speak(u: any) { spoken.push(u.text); timer = setTimeout(() => u.onend?.(), 250); },
      cancel() { if (timer) clearTimeout(timer); },
      pause() {}, resume() {}, getVoices() { return []; },
      speaking: false, pending: false, paused: false,
      addEventListener() {}, removeEventListener() {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  });

test('driving mode reads the book sentence by sentence, pauses and resumes at the same sentence, and keeps the spot', async ({ page }) => {
  await fakeSpeech(page);
  const errors = watchErrors(page);
  const spoken = () => page.evaluate(() => [...(window as any).__spoken] as string[]);

  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('Drive story');
  await page.getByPlaceholder('Paste an English text here…').fill(SENTENCES.join(' '));
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await expect(page.getByRole('button', { name: 'شروع بخش ۱' })).toBeVisible();

  await openTab(page, 'من');
  await page.locator('main').getByText('حالت رانندگی', { exact: true }).first().tap();
  // At hand without scrolling: the choices above it have defaults.
  await expectOnScreen(page.getByRole('button', { name: /شروع شنیدن/ }));
  await page.getByRole('button', { name: /شروع شنیدن/ }).tap();

  await expect.poll(async () => (await spoken()).length).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'مکث' }).tap();
  const atPause = (await spoken()).length;
  await page.waitForTimeout(800);
  expect((await spoken()).length, 'nothing more is read while paused').toBe(atPause);

  await page.getByRole('button', { name: 'ادامه' }).tap();
  await expect.poll(async () => (await spoken()).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(atPause + 1);
  const afterResume = await spoken();
  expect(afterResume[atPause], 'resumes with the sentence that was cut off').toBe(afterResume[atPause - 1]);

  // Played to the end, in order.
  await expect.poll(async () => (await spoken()).at(-1), { timeout: 10_000 }).toBe(SENTENCES.at(-1));
  const order = (await spoken()).filter((t, i, all) => t !== all[i - 1]);
  expect(order).toEqual(SENTENCES);

  // Stopping keeps where listening stopped, on the book itself.
  await page.getByRole('button', { name: 'پایان حالت رانندگی' }).tap();
  await expect.poll(() => page.evaluate(() => new Promise<any>(resolve => {
    const open = indexedDB.open('LinguaCardsDB');
    open.onsuccess = () => {
      const req = open.result.transaction('sources').objectStore('sources').getAll();
      req.onsuccess = () => resolve(req.result[0]?.audioPosition?.chapterId ? 'saved' : 'missing');
    };
  }))).toBe('saved');
  expect(errors).toEqual([]);
});

test('when the AI voice does not answer, driving mode goes on with the device voice', async ({ page }) => {
  await fakeSpeech(page);
  let asked = 0;
  await page.route('**/api/proxy', route => {
    if (route.request().postDataJSON()?.action !== 'ai-speech') return route.fallback();
    asked++; // and never answered
  });
  // Long enough for several of the AI voice's pieces (a few sentences each).
  const text = Array.from({ length: 8 }, (_, i) => `Part ${i + 1} begins here. ${SENTENCES.join(' ')}`).join('\n\n');
  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('Drive story');
  await page.getByPlaceholder('Paste an English text here…').fill(text);
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await openTab(page, 'من');
  await page.locator('main').getByText('حالت رانندگی', { exact: true }).first().tap();
  await page.getByRole('button', { name: 'هوش مصنوعی' }).first().tap();
  await page.getByRole('button', { name: /شروع شنیدن/ }).tap();
  // One wait of ten seconds at most, then the whole section at its pace.
  await expect.poll(() => page.evaluate(() => (window as any).__spoken.some((s: string) => s.includes('Part 8 begins'))), { timeout: 16_000 }).toBe(true);
  expect(await page.evaluate(() => (window as any).__spoken.length)).toBeGreaterThan(2);
  expect(asked, 'one request is out, no more are sent').toBe(1);
});

test('a section listened to counts its words as heard, not as read without looking', async ({ page }) => {
  await fakeSpeech(page);
  await register(page);
  await seedDueCards(page, 1); // harbor
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('Heard story');
  await page.getByPlaceholder('Paste an English text here…').fill(SENTENCES.join(' '));
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await expect(page.getByRole('button', { name: 'شروع بخش ۱' })).toBeVisible();
  await openTab(page, 'من');
  await page.locator('main').getByText('حالت رانندگی', { exact: true }).first().tap();
  await page.getByRole('button', { name: /شروع شنیدن/ }).tap();
  await expect.poll(() => meetings(page), { timeout: 15_000 }).toEqual({ 'e2e-card-0': { '1.0': 2 } });
});
