import { expect, expectOnScreen, test, countRows, openTab, register, seedDueCards, watchErrors } from './helpers';

test('a review of due cards rates each card once and ends', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  await seedDueCards(page, 4);
  // Today shows one way to review; the others are one tap away.
  const review = page.getByRole('region', { name: 'مرور واژه‌ها' });
  await expect(review.getByRole('button', { name: 'جای خالی' })).toHaveCount(0);
  await review.getByRole('button', { name: 'روش‌های دیگر' }).tap();
  await expect(review.getByRole('button', { name: 'جای خالی' })).toBeVisible();
  await review.getByRole('button', { name: '۱۰ واژه' }).tap();
  await expect(review.getByRole('button', { name: '۱۰ واژه' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /شروع مرور/ }).tap();

  for (let i = 1; i <= 4; i++) {
    await expect(page.getByText(new RegExp(`^${'۱۲۳۴'[i - 1]} از ۴$`))).toBeVisible();
    await page.getByRole('button', { name: /نمایش پاسخ/ }).tap();
    await page.getByRole('button', { name: /^خوب/ }).tap();
  }
  await expect(page.getByText('مرور تمام شد')).toBeVisible();
  await expect.poll(() => countRows(page, 'studyHistory')).toBe(4);
  expect(errors).toEqual([]);
});

test('on a card longer than the screen the rating buttons are at hand at once, in a review and in a lesson', async ({ page }) => {
  await register(page);
  await seedDueCards(page, 4, {
    definition: Array.from({ length: 6 }, (_, i) => `definition ${i}, long enough to take a whole line or two on a phone`),
    exampleSentenceTarget: Array.from({ length: 8 }, (_, i) => `Example ${i} says something about the word in a sentence of its own.`),
  });
  await page.getByRole('button', { name: /شروع مرور/ }).tap();
  await page.getByRole('button', { name: /نمایش پاسخ/ }).tap();
  expect(await page.evaluate(() => document.documentElement.scrollHeight / innerHeight), 'the card is long').toBeGreaterThan(1.5);
  for (const name of [/^دوباره/, /^خوب/]) await expectOnScreen(page.getByRole('button', { name }));
  await page.getByRole('button', { name: /^خوب/ }).tap();
  await page.getByRole('button', { name: 'خروج از جلسه' }).tap();
  await page.getByRole('button', { name: 'برگشت', exact: true }).tap();

  await openTab(page, 'من');
  await page.locator('main').getByText('جلسهٔ آموزشی', { exact: true }).first().tap();
  await page.getByRole('button', { name: /شروع و ثبت آموزش/ }).tap();
  await page.getByRole('button', { name: /نمایش پاسخ/ }).tap();
  for (const name of [/^دوباره/, /^خوب/]) await expectOnScreen(page.getByRole('button', { name }));
});
