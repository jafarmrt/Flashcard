import { expect, openTab, register, seedDueCards, test, watchErrors, WORDS } from './helpers';

test('a podcast episode is written from the cards in three parts, plays in English with the Persian meaning when asked, and can be paused and skipped', async ({ page }) => {
  // The device's speech, faked: each piece "takes" 150 ms and is recorded.
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as any).__spoken = spoken;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fake = {
      speak(u: any) { spoken.push(u.text); timer = setTimeout(() => u.onend?.(), 150); },
      cancel() { if (timer) clearTimeout(timer); },
      pause() {}, resume() {}, getVoices() { return []; },
      speaking: false, pending: false, paused: false,
      addEventListener() {}, removeEventListener() {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  });
  // The AI, faked: each part names the words it was asked about.
  const prompts: string[] = [];
  await page.route('**/api/proxy', async route => {
    const body = route.request().postDataJSON() || {};
    if (body.action !== 'gemini-generate') return route.fallback();
    const prompt = String(body.contents);
    prompts.push(prompt);
    const part = prompts.length;
    const asked = WORDS.slice(0, 4).filter(w => prompt.includes(`${w} — sense`));
    return route.fulfill({ json: { text: JSON.stringify({
      title: 'A Night by the Sea',
      segments: [
        { type: 'say', speaker: 'A', text: `Part ${part}. Welcome back.` },
        ...asked.flatMap(w => [{ type: 'say', speaker: 'B', text: `Here is the word ${w}.` }, { type: 'word', word: w }]),
        { type: 'recall', speaker: 'A', word: asked[0], question: `What does ${asked[0]} mean?`, answer: `It is ${asked[0]}.` },
      ],
    }) } });
  });
  const errors = watchErrors(page);
  const spoken = () => page.evaluate(() => [...(window as any).__spoken] as string[]);

  await register(page);
  await seedDueCards(page, 4);
  await openTab(page, 'من');
  await page.locator('main').getByText('پادکست واژه‌ها', { exact: true }).first().tap();
  await page.getByRole('button', { name: /گفت‌وگوی دو نفره/ }).tap();
  await page.getByText('معنی فارسی بعد از هر واژه').tap();
  await page.getByRole('button', { name: 'ساخت قسمت تازه' }).tap();
  await expect(page.getByText(/قسمت تازه آماده است/)).toBeVisible();
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toContain('ENTIRELY in English');
  expect(prompts[0]).toContain('A (the host) and B');
  await expect(page.getByText('A Night by the Sea')).toBeVisible();

  await page.getByRole('button', { name: 'پخش', exact: true }).tap();
  await expect.poll(async () => (await spoken()).includes('معنی 0'), { timeout: 10_000 }).toBe(true);
  const order = await spoken();
  expect(order.slice(0, 3)).toEqual(['Part 1. Welcome back.', 'Here is the word harbor.', 'harbor']);
  expect(order[3], 'the Persian meaning right after the word').toBe('معنی 0');

  await page.getByRole('button', { name: 'مکث پخش' }).tap();
  const atPause = (await spoken()).length;
  await page.waitForTimeout(600);
  expect((await spoken()).length, 'nothing is said while paused').toBe(atPause);
  await page.getByRole('button', { name: 'ادامه پخش' }).tap();

  await page.getByRole('button', { name: 'بخش بعدی' }).tap();
  await expect.poll(async () => (await spoken()).includes('Part 2. Welcome back.'), { timeout: 10_000 }).toBe(true);

  await page.getByRole('button', { name: /^پایان$/ }).tap();
  await expect(page.getByRole('button', { name: 'ادامه', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
