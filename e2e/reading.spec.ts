import { countRows, expect, expectOnScreen, meetings, openTab, register, seedDueCards, test, watchErrors } from './helpers';

const TEXT = 'The old harbor was quiet at dusk. A small boat drifted past the beacon, and the sailors watched the water shiver under the wind.';

test('a pasted text is read, a tapped word becomes a card with its sentence, and the section is finished', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  const cardsBefore = await countRows(page, 'flashcards');

  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('E2E story');
  await page.getByPlaceholder('Paste an English text here…').fill(TEXT);
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await page.getByRole('button', { name: 'شروع بخش ۱' }).tap();

  await page.getByRole('button', { name: 'harbor', exact: true }).tap();
  const sheet = page.getByRole('region', { name: 'جزئیات واژه' });
  await expect(sheet.getByText('بندر')).toBeVisible();
  await sheet.getByRole('button', { name: '+ کارت' }).tap();
  await expect.poll(() => countRows(page, 'flashcards')).toBe(cardsBefore + 1);
  const card = await page.evaluate(() => new Promise<any>(resolve => {
    const open = indexedDB.open('LinguaCardsDB');
    open.onsuccess = () => {
      const req = open.result.transaction('flashcards').objectStore('flashcards').getAll();
      req.onsuccess = () => resolve(req.result.find((c: any) => c.front === 'harbor'));
    };
  }));
  expect(card?.back).toContain('بندر');
  expect(card?.sourceSentence).toContain('The old harbor was quiet at dusk.');

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /پایان این بخش/ }).tap();
  await expect.poll(() => page.evaluate(() => new Promise<number>(resolve => {
    const open = indexedDB.open('LinguaCardsDB');
    open.onsuccess = () => {
      const req = open.result.transaction('chapters').objectStore('chapters').getAll();
      req.onsuccess = () => resolve(req.result.reduce((n: number, c: any) => n + (c.completed?.length || 0), 0));
    };
  }))).toBe(1);
  expect(errors).toEqual([]);
});

test('a word finds its card only through a sure form; a wrong guess is one tap from the dictionary', async ({ page }) => {
  const errors = watchErrors(page);
  // "grind" is a verb here (the shared fake calls every word a noun).
  await page.route('**/api/proxy', async route => {
    const body = route.request().postDataJSON() || {};
    const term = body.word || body.term;
    if ((body.action === 'free-enrich' || body.action === 'dictionary-lookup') && term === 'grind') {
      return route.fulfill({ json: {
        found: true, headword: 'grind', pronunciation: '', partOfSpeech: 'verb',
        definitions: ['to crush into small pieces'], examples: [], translation: 'آسیاب کردن', collocations: [],
      } });
    }
    return route.fallback();
  });
  await register(page);
  await seedDueCards(page, 1); // a "harbor" card, made on another device
  const cardsBefore = await countRows(page, 'flashcards');
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('E2E forms');
  await page.getByPlaceholder('Paste an English text here…').fill('They grind the corn. He fell to the ground. Two harbors and one harbor.');
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await page.getByRole('button', { name: 'شروع بخش ۱' }).tap();
  const sheet = page.getByRole('region', { name: 'جزئیات واژه' });

  await page.getByRole('button', { name: 'grind', exact: true }).tap();
  await expect(sheet.getByText('آسیاب کردن')).toBeVisible();
  await sheet.getByRole('button', { name: '+ کارت' }).tap();
  await expect.poll(() => countRows(page, 'flashcards')).toBe(cardsBefore + 1);

  // "ground" is not surely "grind": the dictionary answers, the card is offered.
  await page.getByRole('button', { name: 'ground', exact: true }).tap();
  await expect(sheet.getByText('بندر')).toBeVisible();
  await expect(sheet.getByText('از کارت خودت')).toHaveCount(0);
  await sheet.getByRole('button', { name: /شاید شکلی از/ }).tap();
  await expect(sheet.getByText('آسیاب کردن')).toBeVisible();
  await expect(sheet.getByText(/از کارت خودت/)).toBeVisible();

  // "harbors" surely is "harbor": the card shows, with the way back to the dictionary.
  await page.getByRole('button', { name: 'harbors', exact: true }).tap();
  await expect(sheet.getByText('معنی 0')).toBeVisible();
  await expect(sheet.getByText(/از کارت خودت/)).toBeVisible();
  await sheet.getByRole('button', { name: /این واژه نیست/ }).tap();
  await expect(sheet.getByRole('button', { name: '+ کارت' })).toBeVisible();
  await expect(sheet.getByText(/از کارت خودت/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a note is written on a word, opens first on that word, and is deleted with nothing of it kept', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('E2E notes');
  await page.getByPlaceholder('Paste an English text here…').fill(TEXT);
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await page.getByRole('button', { name: 'شروع بخش ۱' }).tap();

  await page.getByRole('button', { name: 'beacon', exact: true }).tap();
  await page.getByRole('region', { name: 'جزئیات واژه' }).getByRole('button', { name: '✎ یادداشت' }).tap();
  const editor = page.getByRole('region', { name: 'یادداشت' });
  await editor.getByRole('textbox').fill('a light for ships');
  await editor.getByRole('button', { name: 'ذخیره' }).tap();
  await expect.poll(() => countRows(page, 'notes')).toBe(1);

  await page.getByRole('button', { name: 'beacon', exact: true }).tap();
  const viewer = page.getByRole('region', { name: 'یادداشت‌های این واژه' });
  await expect(viewer.getByText('a light for ships')).toBeVisible();
  await viewer.getByRole('button', { name: 'معنی این واژه' }).tap();
  await expect(page.getByRole('region', { name: 'جزئیات واژه' }).getByText('بندر')).toBeVisible();

  await page.getByRole('button', { name: 'beacon', exact: true }).tap();
  await viewer.getByRole('button', { name: 'ویرایش' }).tap();
  await expect(editor.getByRole('textbox')).toHaveValue('a light for ships');
  page.once('dialog', d => d.accept());
  await editor.getByRole('button', { name: 'حذف' }).tap();
  await expect.poll(() => page.evaluate(() => new Promise<any>(resolve => {
    const open = indexedDB.open('LinguaCardsDB');
    open.onsuccess = () => {
      const req = open.result.transaction('notes').objectStore('notes').getAll();
      req.onsuccess = () => resolve(req.result.map((n: any) => [n.isDeleted, n.text, n.quote]));
    };
  }))).toEqual([[true, '', '']]);
  expect(errors).toEqual([]);
});

test('a tapped word is never left under its own sheet, wherever on the screen it was', async ({ page }) => {
  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('Long story');
  const line = 'The small boats came slowly back toward the quiet harbor while people waited there. ';
  await page.getByPlaceholder('Paste an English text here…').fill(line.repeat(18));
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await page.getByRole('button', { name: 'شروع بخش ۱' }).tap();
  await page.locator('[data-wi="0"]').waitFor();
  const sheet = page.getByRole('region', { name: 'جزئیات واژه' });
  for (const y of [180, 240, 275, 300, 420, 560]) {
    await page.evaluate(() => window.scrollTo(0, 500));
    const at = await page.evaluate(line => {
      const word = Array.from(document.querySelectorAll<HTMLElement>('[data-wi]')).find(el => {
        const box = el.getBoundingClientRect();
        return box.top <= line && box.bottom > line && /^[a-z]{4,}$/.test(el.textContent || '');
      });
      return word?.dataset.wi;
    }, y);
    expect(at, `a word at ${y}`).toBeTruthy();
    const word = page.locator(`[data-wi="${at}"]`);
    await word.tap();
    await expect(sheet).toBeVisible();
    await expectOnScreen(word);
    await sheet.getByRole('button', { name: 'بستن' }).tap();
    await expect(sheet).toHaveCount(0);
  }
  // The same words again, tapped at other places of the text: each stays in
  // view where it was tapped, not where it was first looked up.
  const words = await page.locator('[data-wi]').count();
  for (const back of [2, 12, 25, 40, 55]) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const word = page.locator(`[data-wi="${words - back}"]`);
    await word.tap();
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(700); // until the page is at rest
    await expectOnScreen(word);
    await sheet.getByRole('button', { name: 'بستن' }).tap();
    await expect(sheet).toHaveCount(0);
  }
});

test('finishing a section counts its carded words, and tells a looked-up one from one read without looking', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  // Learned cards: no meaning is written above them in the text.
  await seedDueCards(page, 2, { stability: 20, interval: 20, repetition: 4 }); // harbor, beacon
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('E2E meetings');
  await page.getByPlaceholder('Paste an English text here…').fill(TEXT);
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await page.getByRole('button', { name: 'شروع بخش ۱' }).tap();

  await page.getByRole('button', { name: 'harbor', exact: true }).tap();
  await expect(page.getByRole('region', { name: 'جزئیات واژه' }).getByText('معنی 0')).toBeVisible();
  const met = () => meetings(page);
  // The look is noted at once, before the section is finished.
  await expect.poll(met).toEqual({ 'e2e-card-0': { '1.0': 0 } });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /پایان این بخش/ }).tap();
  await expect.poll(met).toEqual({ 'e2e-card-0': { '1.0': 0 }, 'e2e-card-1': { '1.0': 1 } });
  await expect(page.getByText(/۲ واژهٔ کارت‌دار دیدی، ۱ تا بدون نگاه به معنی/)).toBeVisible();

  // The review's answer says so.
  await openTab(page, 'امروز');
  await page.getByRole('button', { name: /شروع مرور/ }).tap();
  const seen = new Set<string>();
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: /نمایش پاسخ|دیدن پاسخ/ }).first().tap();
    const line = page.getByText(/^در ۱ بخش به آن رسیدی/);
    await expect(line).toBeVisible();
    seen.add((await line.textContent()) || '');
    await page.getByRole('button', { name: /^خوب/ }).tap();
  }
  expect(seen).toEqual(new Set(['در ۱ بخش به آن رسیدی.', 'در ۱ بخش به آن رسیدی، ۱ بار بدون نگاه به معنی.']));
  expect(errors).toEqual([]);
});

test('a word with its meaning written above it does not count as read without looking', async ({ page }) => {
  await register(page);
  await seedDueCards(page, 1); // a card still new to the learner
  await openTab(page, 'کتابخانه');
  await page.getByPlaceholder('مثلاً فصل اول کتاب').fill('E2E gloss');
  await page.getByPlaceholder('Paste an English text here…').fill(TEXT);
  await page.getByRole('button', { name: 'ساختن مسیر' }).tap();
  await page.getByRole('button', { name: 'شروع بخش ۱' }).tap();
  await expect(page.getByText('معنی 0')).toBeVisible();
  await page.getByRole('button', { name: /پایان این بخش/ }).tap();
  await expect.poll(() => meetings(page)).toEqual({ 'e2e-card-0': { '1.0': 0 } });
});
