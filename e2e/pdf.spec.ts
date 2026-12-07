import { expect, openTab, register, test, watchErrors } from './helpers';
import { makePdf, type FixtureLine } from './pdfFixture';

// A book's PDF as it comes: a running header and a page number on every
// page, a footnote, a word broken at a line's end, a paragraph that goes
// on over the page, and chapter titles in bigger type.
const body = (texts: string[], from = 480): FixtureLine[] => texts.map((text, i) => ({ text, x: 50, y: from - i * 14, size: 11 }));
const header = (n: number): FixtureLine[] => [
  { text: 'THE OLD HARBOR', x: 150, y: 570, size: 9 },
  { text: String(n), x: 195, y: 40, size: 9 },
];
const PAGES: FixtureLine[][] = [
  [
    { text: 'CHAPTER ONE', x: 50, y: 520, size: 18 },
    ...body([
      'The old harbor was quiet at dusk and the small boats rocked',
      'slowly on the dark water while the gulls flew over the bea-',
      'con at the end of the long wooden pier, and nobody came to',
    ]),
    { text: '1', x: 195, y: 40, size: 9 },
  ],
  [
    ...header(2),
    ...body(['look at the sea that night.', 'The sailors slept in their houses near the water.']),
    { text: '1 A beacon is a light that guides ships.', x: 50, y: 70, size: 8 },
  ],
  [...header(3), { text: 'CHAPTER TWO', x: 50, y: 520, size: 18 }, ...body(['In the morning the bell rang and everyone woke up.'])],
  [...header(4), ...body(['The story ended with the evening tide.'])],
];

test('a PDF book comes in clean: no page numbers, headers or footnotes, words and paragraphs whole', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByRole('tab', { name: 'فایل کتاب' }).tap();
  await page.locator('input[type="file"]').setInputFiles({ name: 'The_Old_Harbor.pdf', mimeType: 'application/pdf', buffer: makePdf(PAGES) });

  const preview = page.getByRole('region', { name: 'پیش‌نمایش' });
  await expect(preview.getByText(/از ۴ صفحهٔ PDF/)).toBeVisible({ timeout: 20_000 });
  await expect(preview.getByRole('textbox').first()).toHaveValue('The Old Harbor');
  await expect(preview.getByText('CHAPTER ONE')).toBeVisible();
  await expect(preview.getByText('CHAPTER TWO')).toBeVisible();
  const sample = await preview.locator('p[dir="ltr"]').first().innerText();
  expect(sample).toContain('over the beacon at the end of the long wooden pier, and nobody came to look at the sea that night.');
  expect(sample).not.toMatch(/THE OLD HARBOR|guides ships|\n\d+\n/);

  // Only the second chapter's pages.
  await preview.getByRole('spinbutton').first().fill('3');
  await preview.getByRole('button', { name: 'همین صفحه‌ها' }).tap();
  await expect(preview.getByText(/In the morning the bell rang/)).toBeVisible();
  await expect(preview.getByText(/over the beacon/)).toHaveCount(0);
  await preview.getByRole('spinbutton').first().fill('1');
  await preview.getByRole('button', { name: 'همین صفحه‌ها' }).tap();
  await expect(preview.getByText('CHAPTER ONE')).toBeVisible();

  await preview.getByRole('button', { name: 'افزودن به کتابخانه' }).tap();
  await expect(page.getByText('The Old Harbor').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a scanned PDF (no text) is told apart, with a plain message', async ({ page }) => {
  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByRole('tab', { name: 'فایل کتاب' }).tap();
  await page.locator('input[type="file"]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: makePdf([[], []]) });
  await expect(page.getByRole('alert')).toContainText('اسکن');
});

// A book as a browser prints it: justified and hyphenated (with the
// typographic hyphen), indented paragraphs, a running header and a page
// number on every page, a raised note marker. Made here, so no binary
// file sits in the repository.
const bookHtml = () => {
  const para = (n: number) => Array.from({ length: n }, (_, i) => `The harbour master, who had watched the ${['grey', 'restless', 'silver', 'patient'][i % 4]} water for thirty years, considered the extraordinary circumstances of the night with unaccustomed seriousness.`).join(' ');
  return `<html><head><style>
    @page { size: A5; margin: 22mm 18mm; }
    body { font-family: Georgia, serif; font-size: 11pt; line-height: 1.45; text-align: justify; hyphens: auto; }
    h1 { font-size: 20pt; margin: 30mm 0 10mm; break-before: page; }
    h1:first-child { break-before: auto; }
    p { margin: 0; text-indent: 1.5em; }
  </style></head><body lang="en">
    <h1>Chapter One</h1><p>${para(6)}<sup>1</sup> And so the night went on.</p><p>${para(8)}</p>
    <h1>Chapter Two</h1><p>${para(7)}</p><p>“Why?” he asked. Mr. Smith did not answer.</p>
  </body></html>`;
};

test('a PDF printed by a browser (hyphenated, justified, running header, page numbers) reads clean', async ({ page, browser }) => {
  const printer = await browser.newPage();
  await printer.setContent(bookHtml());
  const pdf = await printer.pdf({
    format: 'A5', displayHeaderFooter: true, outline: true,
    headerTemplate: '<div style="font-size:8px;width:100%;text-align:center">THE NIGHT HARBOUR</div>',
    footerTemplate: '<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span></div>',
    margin: { top: '22mm', bottom: '22mm', left: '18mm', right: '18mm' },
  });
  await printer.close();

  const errors = watchErrors(page);
  await register(page);
  await openTab(page, 'کتابخانه');
  await page.getByRole('tab', { name: 'فایل کتاب' }).tap();
  await page.locator('input[type="file"]').setInputFiles({ name: 'night-harbour.pdf', mimeType: 'application/pdf', buffer: pdf });
  const preview = page.getByRole('region', { name: 'پیش‌نمایش' });
  await expect(preview.getByText(/صفحهٔ PDF/)).toBeVisible({ timeout: 20_000 });
  await expect(preview.getByText('Chapter One', { exact: true })).toBeVisible();
  await expect(preview.getByText('Chapter Two', { exact: true })).toBeVisible();
  const sample = await preview.locator('p[dir="ltr"]').first().innerText();
  expect(sample.startsWith('The harbour master')).toBe(true);
  expect(sample).toContain('unaccustomed seriousness');
  expect(sample).not.toMatch(/THE NIGHT HARBOUR|[a-z][-‐] [a-z]|it\.1/);
  expect(errors).toEqual([]);
});
