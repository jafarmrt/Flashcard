import { expect, expectOnScreen, openTab, register, seedDueCards, test, watchErrors, WORDS } from './helpers';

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
  // At hand without scrolling: the choices above it have defaults.
  await expectOnScreen(page.getByRole('button', { name: 'ساخت قسمت تازه' }));
  await page.getByRole('button', { name: 'ساخت قسمت تازه' }).tap();
  await expect(page.getByText(/قسمت تازه آماده است/)).toBeVisible();
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toContain('ENTIRELY in English');
  expect(prompts[0]).toContain('A (the host) and B');
  await expect(page.getByText('A Night by the Sea')).toBeVisible();

  await page.getByRole('button', { name: 'رانندگی', exact: true }).tap();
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
  await expect(page.getByRole('button', { name: 'ادامهٔ گوش دادن' })).toBeVisible();
  expect(errors).toEqual([]);
});

// The device's voice and the AI, faked as in the first check, on any page.
async function fakeVoiceAndAi(page: import('@playwright/test').Page) {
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
  // Half a second of silence as a WAV: what the AI voice "says".
  const rate = 24000;
  const pcm = Buffer.alloc(rate); // 0.5 s of 16-bit mono
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8); header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  const wav = Buffer.concat([header, pcm]).toString('base64');
  let part = 0;
  await page.route('**/api/proxy', async route => {
    const body = route.request().postDataJSON() || {};
    if (body.action === 'ai-speech') return route.fulfill({ json: { data: wav, mimeType: 'audio/wav' } });
    if (body.action !== 'gemini-generate') return route.fallback();
    part = part % 3 + 1;
    const asked = WORDS.slice(0, 4).filter(w => String(body.contents).includes(`${w} — sense`));
    return route.fulfill({ json: { text: JSON.stringify({
      title: 'A Night by the Sea',
      segments: [
        { type: 'say', speaker: 'A', text: `Part ${part}. Welcome back.` },
        ...asked.flatMap(w => [{ type: 'say', speaker: 'A', text: `Here is the word ${w}.` }, { type: 'word', word: w }]),
      ],
    }) } });
  });
}

test('an episode is read on screen, listened to with a time bar, and its place and script reach another device', async ({ browser }) => {
  const { devices } = await import('@playwright/test');
  const { fakeOutsideServices, signIn } = await import('./helpers');
  const phone = await browser.newContext({ ...devices['iPhone 13'] });
  const laptop = await browser.newContext({ ...devices['iPhone 13'] });
  await fakeOutsideServices(phone);
  await fakeOutsideServices(laptop);
  const a = await phone.newPage();
  const b = await laptop.newPage();
  await fakeVoiceAndAi(a);
  await fakeVoiceAndAi(b);
  const errors = [...[a, b].map(p => watchErrors(p))];
  const spoken = () => a.evaluate(() => [...(window as any).__spoken] as string[]);

  const name = await register(a);
  await seedDueCards(a, 4);
  await openTab(a, 'من');
  await a.locator('main').getByText('پادکست واژه‌ها', { exact: true }).first().tap();
  await a.getByRole('button', { name: 'ساخت قسمت تازه' }).tap();
  await expect(a.getByText(/قسمت تازه آماده است/)).toBeVisible();

  // The script, without playing.
  await a.getByRole('button', { name: 'متن', exact: true }).tap();
  await expect(a.getByText('Part 2. Welcome back.')).toBeVisible();

  // Listening: estimated time, a tap on a line plays from there, +30 s moves on.
  await a.getByRole('button', { name: 'گوش دادن', exact: true }).tap();
  await expect(a.getByRole('slider', { name: 'جای پخش' })).toBeVisible();
  await expect(a.getByText(/^≈ /)).toBeVisible();
  await expect.poll(async () => (await spoken())[0]).toBe('Part 1. Welcome back.');
  await a.getByRole('button', { name: /Part 3\. Welcome back\./ }).tap();
  await expect.poll(async () => (await spoken()).includes('Part 3. Welcome back.')).toBe(true);
  await a.getByRole('button', { name: 'مکث' }).tap();
  await a.getByRole('button', { name: 'برگشت' }).first().tap();
  await expect(a.getByRole('button', { name: 'ادامهٔ گوش دادن' })).toBeVisible();

  // The other device, once the phone has sent it (two seconds after a
  // change, and at least twenty after the sync before: useAppLogic
  // AUTO_SYNC_GAP_MS): the episode, its script and where listening stopped.
  await expect.poll(() => a.evaluate(async () => {
    const res = await fetch('/api/proxy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync', since: 0, changes: {} }) });
    const rows = (await res.json()).changes?.podcastEpisodes || [];
    return rows.length === 1 && rows[0].position > 0;
  }), { timeout: 30_000 }).toBe(true);
  await signIn(b, name);
  await openTab(b, 'من');
  await b.locator('main').getByText('پادکست واژه‌ها', { exact: true }).first().tap();
  await expect(b.getByText('A Night by the Sea')).toBeVisible({ timeout: 20_000 });
  await expect(b.getByRole('button', { name: 'ادامهٔ گوش دادن' })).toBeVisible();
  await b.getByRole('button', { name: 'متن', exact: true }).tap();
  await expect(b.getByText('Part 1. Welcome back.')).toBeVisible();

  // Deleted on one device, gone on the other.
  await b.getByRole('button', { name: 'حذف', exact: true }).tap();
  await expect(b.getByText('هنوز قسمتی نساخته‌ای.')).toBeVisible();
  await expect.poll(() => b.evaluate(async () => {
    const res = await fetch('/api/proxy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync', since: 0, changes: {} }) });
    const rows = (await res.json()).changes?.podcastEpisodes || [];
    return rows.length === 1 && rows[0].isDeleted === true && rows[0].segments.length === 0;
  }), { timeout: 30_000 }).toBe(true);
  await a.reload();
  await openTab(a, 'من');
  await a.locator('main').getByText('پادکست واژه‌ها', { exact: true }).first().tap();
  await expect(a.getByText('هنوز قسمتی نساخته‌ای.')).toBeVisible({ timeout: 20_000 });

  expect(errors.flat()).toEqual([]);
  await phone.close();
  await laptop.close();
});

test('with the AI voice the episode becomes one sound file: every second reachable, and the file can be saved', async ({ page }) => {
  await fakeVoiceAndAi(page);
  const errors = watchErrors(page);
  await register(page);
  await seedDueCards(page, 4);
  await openTab(page, 'من');
  await page.locator('main').getByText('پادکست واژه‌ها', { exact: true }).first().tap();
  await page.getByRole('button', { name: 'هوش مصنوعی', exact: true }).tap();
  await page.getByRole('button', { name: 'ساخت قسمت تازه' }).tap();
  await expect(page.getByText(/قسمت تازه آماده است/)).toBeVisible();

  await page.getByRole('button', { name: 'ساخت فایل صوتی' }).tap();
  await expect(page.getByText(/فایل صوتی آماده است/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/فایل صوتی آماده$/)).toBeVisible();

  await page.getByRole('button', { name: 'گوش دادن', exact: true }).tap();
  const slider = page.getByRole('slider', { name: 'جای پخش' });
  await expect(slider).toBeVisible();
  await expect(page.getByText(/^≈ /)).toHaveCount(0); // exact times
  await expect(page.getByRole('link', { name: /ذخیرهٔ فایل/ })).toHaveAttribute('download', /\.wav$/);
  await page.getByRole('button', { name: 'ده ثانیه جلو' }).tap();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThanOrEqual(9_000);
  await page.getByRole('button', { name: 'ده ثانیه عقب' }).tap();
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(9_000);
  expect(errors).toEqual([]);
});
