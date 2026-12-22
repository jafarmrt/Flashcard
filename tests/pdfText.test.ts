import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanPdfText, columnGutter, isPageNumber, joinLines, linesOfItems, looksScanned, pdfParagraphs, pdfToSource, PdfImportError,
  withoutPageFurniture, type PdfBook, type PdfLine, type PdfPage,
} from '../services/pdfText';

// A page as a book lays it out: 11-point text from x 72, 14 points apart,
// starting 90 points from the top.
const W = 432;
const H = 648;
const FULL = 360; // a full line's right edge
const line = (text: string, top: number, opts: Partial<PdfLine> = {}): PdfLine =>
  ({ text, x: 72, right: FULL, top, size: 11, ...opts });
const page = (lines: PdfLine[]): PdfPage => ({ lines, width: W, height: H });
// Body lines from a top, one under the other; the last of a paragraph is short.
const body = (texts: string[], from = 90, lastShort = true): PdfLine[] =>
  texts.map((t, i) => line(t, from + i * 14, i === texts.length - 1 && lastShort ? { right: 200 } : {}));

test('pieces of a page become lines: by baseline, left to right, spaced, without note markers or ligatures', () => {
  const items = [
    { str: 'The old', x: 72, y: 500, width: 40, size: 11 },
    { str: 'harbor', x: 115, y: 500, width: 35, size: 11 }, // a gap: a space
    { str: '¹', x: 150, y: 504, width: 4, size: 6 }, // a raised note marker
    { str: 'was ﬁne.', x: 156, y: 500.4, width: 40, size: 11 },
    { str: 'Next line', x: 72, y: 486, width: 50, size: 11 },
    { str: 'pre­face', x: 72, y: 472, width: 30, size: 11 },
  ];
  items.push(
    { str: 'Raised', x: 72, y: 400, width: 34, size: 11 },
    { str: '2', x: 106, y: 403.5, width: 4, size: 9 }, // a little smaller, raised: a marker
    { str: 'and 1912 stays.', x: 112, y: 400, width: 70, size: 11 },
  );
  const lines = linesOfItems(items, H);
  assert.deepEqual(lines.map(l => l.text), ['The old harbor was fine.', 'Next line', 'preface', 'Raised and 1912 stays.']);
  assert.equal(Math.round(lines[0].top), H - 500);
  assert.equal(lines[0].x, 72);
  assert.equal(cleanPdfText('  a​  ﬂow '), 'a flow');
});

test('a page in two columns is read down the left column, then the right', () => {
  const item = (str: string, x: number, y: number, width = 150, size = 10) => ({ str, x, y, width, size });
  const items = [
    item('A TITLE ACROSS BOTH COLUMNS', 100, 560, 230, 16),
    item('Left one starts here and', 40, 520), item('Right one goes on with', 230, 520),
    item('goes down the left side.', 40, 506), item('the second column text.', 230, 506),
    item('Left ends.', 40, 492, 50), item('Right ends.', 230, 492, 55),
    item('more left text here', 40, 478), item('more right text here', 230, 478),
  ];
  assert.ok(columnGutter(items, 420) !== null);
  assert.deepEqual(linesOfItems(items, 600, 420).map(l => l.text), [
    'A TITLE ACROSS BOTH COLUMNS',
    'Left one starts here and', 'goes down the left side.', 'Left ends.', 'more left text here',
    'Right one goes on with', 'the second column text.', 'Right ends.', 'more right text here',
  ]);
  // One column of text across the page has no gutter.
  const single = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => item(`A full line of text number ${i}`, 40, 520 - i * 14, 340));
  assert.equal(columnGutter(single, 420), null);
});

test('page numbers are known in their usual forms', () => {
  for (const t of ['12', '- 12 -', '— 7 —', 'Page 12', '12 of 300', 'xiv', '[3]']) assert.ok(isPageNumber(t), t);
  for (const t of ['12 Angry Men', 'Chapter 1', 'It was 1912.']) assert.ok(!isPageNumber(t), t);
});

test('running headers, page numbers and footnotes go; a chapter title stays', () => {
  const pages = [
    page([line('CHAPTER ONE', 60, { size: 18, right: 220 }), ...body(['It was a quiet night at the', 'harbor and nobody came.']), line('1', 620, { right: 80 })]),
    page([line('2   THE OLD HARBOR', 40, { size: 9 }), ...body(['The boats were tied to the', 'wooden posts.']), line('* A note about posts.', 600, { size: 8 }), line('2', 620)]),
    page([line('THE OLD HARBOR   3', 40, { size: 9 }), ...body(['Morning came slowly over the', 'water.'])]),
    page([line('4   THE OLD HARBOR', 40, { size: 9 }), ...body(['A gull cried over the', 'beacon.']), line('Page 4', 620)]),
  ];
  const clean = withoutPageFurniture(pages, 11);
  const texts = clean.flatMap(p => p.lines.map(l => l.text));
  assert.ok(texts.includes('CHAPTER ONE'), 'a big title is never a header');
  for (const gone of ['1', '2', 'Page 4', '2   THE OLD HARBOR', 'THE OLD HARBOR   3', '* A note about posts.']) {
    assert.ok(!texts.includes(gone), gone);
  }
  assert.ok(texts.includes('wooden posts.'));
});

test('a page all in small print keeps its lines', () => {
  const small = page([line('Appendix text in small print', 90, { size: 8 }), line('goes on here.', 102, { size: 8 })]);
  const [kept] = withoutPageFurniture([page(body(['Body text of the book.'])), small], 11).slice(1);
  assert.equal(kept.lines.length, 2);
});

test('lines become paragraphs: broken words mended, indents and gaps start a new one, pages run on', () => {
  const pages = [
    page([
      line('CHAPTER ONE', 60, { size: 18, right: 220 }),
      line('The harbor was quiet. The boats were con-', 90),
      line('tinue to rock on the water, and a well-', 104),
      line('known gull sat on the post.', 118, { right: 220 }),
      line('Then the bell rang across the bay and the', 132, { x: 90 }), // indented: a new paragraph
      line('sailors woke up one by one in the dark', 146),
    ]),
    page([
      line('and went down to their boats.', 90, { right: 230 }), // runs on from the page before
      line('Nobody spoke.', 130, { right: 150 }), // after a wide gap: a new paragraph
    ]),
  ];
  const paragraphs = pdfParagraphs(pages, 11);
  assert.deepEqual(paragraphs.map(p => p.text), [
    'CHAPTER ONE',
    'The harbor was quiet. The boats were continue to rock on the water, and a well-known gull sat on the post.',
    'Then the bell rang across the bay and the sailors woke up one by one in the dark and went down to their boats.',
    'Nobody spoke.',
  ]);
  assert.equal(paragraphs[0].heading, true);
  assert.equal(paragraphs[2].page, 0, 'a paragraph belongs to the page it starts on');
});

test('a sentence ended at a page end starts a new paragraph on the next page, unless it goes on in lower case', () => {
  const ended = pdfParagraphs([page(body(['First page ends here.'], 90, false)), page(body(['Second page starts anew.']))], 11);
  assert.equal(ended.length, 2);
  const goesOn = pdfParagraphs([page(body(['He said: "Wait."'], 90, false)), page(body(['and then he left.']))], 11);
  assert.equal(goesOn.length, 1);
  assert.equal(joinLines('half-', 'way'), 'half-way');
  assert.equal(joinLines('to-', 'day'), 'today');
  assert.equal(joinLines('a long —', 'pause'), 'a long —pause');
  assert.equal(joinLines('BIG-', 'Case'), 'BIG- Case', 'an upper-case start is not a broken word');
  // Typographic and soft hyphens, as Chromium, Word and InDesign write them.
  assert.equal(joinLines(cleanPdfText('unac\u2010'), 'customed'), 'unaccustomed');
  assert.equal(cleanPdfText('well\u2011known'), 'well-known');
  assert.equal(joinLines(cleanPdfText('Self\u00ad'), 'ish'), 'Selfish', 'a soft hyphen always joins');
  assert.equal(cleanPdfText('sel\u00adfish'), 'selfish');
});

const bookPages = (): PdfPage[] => [
  page([line('A Title Page', 200, { size: 20 })]),
  page([line('Chapter 1', 60, { size: 16 }), ...body(['The first chapter tells of the harbor and its', 'boats in the quiet of the night.']), line('1', 620)]),
  page([line('2   THE HARBOR', 40, { size: 9 }), ...body(['It goes on with the gulls and the', 'water.']), line('2', 620)]),
  page([line('Chapter 2', 60, { size: 16 }), ...body(['The second chapter begins at dawn with the', 'bell ringing.']), line('3', 620)]),
  page([line('4   THE HARBOR', 40, { size: 9 }), ...body(['And it ends when the sailors', 'come home.']), line('4', 620)]),
  page([line('6   THE HARBOR', 40, { size: 9 }), ...body(['A last page of notes.']), line('5', 620)]),
];

test('chapters come from the PDF\'s contents, page to page; without them from headings', () => {
  const marked: PdfBook = { pages: bookPages(), marks: [{ title: 'Chapter 1', page: 1 }, { title: 'Chapter 2', page: 3 }], title: 'The Harbor', author: 'A. Writer' };
  const source = pdfToSource(marked, 'harbor.pdf');
  assert.equal(source.title, 'The Harbor');
  assert.equal(source.author, 'A. Writer');
  assert.deepEqual(source.chapters.map(c => c.title), ['Opening', 'Chapter 1', 'Chapter 2']);
  assert.equal(source.chapters[1].text,
    'The first chapter tells of the harbor and its boats in the quiet of the night.\n\nIt goes on with the gulls and the water.',
    'the title is the chapter\'s name, not its first line');
  assert.ok(!/THE HARBOR|\n\d\n/.test(source.chapters.map(c => c.text).join('\n')), 'no headers or page numbers');

  const plain = pdfToSource({ pages: bookPages(), marks: [] }, 'harbor');
  assert.equal(plain.title, 'harbor');
  assert.deepEqual(plain.chapters.map(c => c.title), ['Opening', 'Chapter 1', 'Chapter 2']);

  const range = pdfToSource(marked, 'harbor.pdf', { from: 4, to: 5 });
  assert.equal(range.chapters.length, 1);
  assert.ok(range.chapters[0].text.startsWith('Chapter 2'));
});

test('a scanned PDF is told apart', () => {
  const scan: PdfBook = { pages: [page([]), page([line('12', 620)])], marks: [] };
  assert.ok(looksScanned(scan.pages));
  assert.throws(() => pdfToSource(scan, 'scan'), (e: unknown) => e instanceof PdfImportError && /اسکن/.test((e as Error).message));
});

// A chapter's first letter, three lines tall, with its lines beside it.
const opening = (letter: string, lines: string[], beside = 3) => [
  { str: letter, x: 72, y: 472, width: 20, size: 44 },
  { str: ' ', x: 92, y: 472, width: 6, size: 44 },
  ...lines.map((str, i) => ({ str, x: i < beside ? 95 : 72, y: 500 - i * 14, width: i < beside ? 265 : 288, size: 11 })),
];

test('a chapter\'s big first letter goes to its word and leaves the lines beside it whole', () => {
  const texts = ['t was late when the small boat came', 'back to the old harbor, and nobody was', 'waiting for it on the pier that', 'evening. The lamp burned low, and then', 'the keeper went to bed.'];
  for (const beside of [2, 3, 4]) { // the last line beside it may stand below the letter
    const lines = linesOfItems(opening('I', texts, beside), H);
    assert.deepEqual(lines.map(l => l.text), [`I${texts[0]}`, ...texts.slice(1)]);
    assert.deepEqual(pdfParagraphs([{ lines, width: W, height: H }], 11).map(p => p.text), [`I${texts.join(' ')}`]);
  }
});

test('a big "A" or "I" is a word of its own only where the text says so', () => {
  const first = (letter: string, text: string) => linesOfItems(opening(letter, [text, 'and more of it here', 'and here']), H)[0].text;
  assert.equal(first('A', 'man stood by the window'), 'A man stood by the window');
  assert.equal(first('A', 'fter the storm they left'), 'After the storm they left');
  assert.equal(first('A', 'LICE was beginning to tire'), 'ALICE was beginning to tire');
  assert.equal(first('I', 'had never seen it so empty'), 'I had never seen it so empty');
  assert.equal(first('“I', '’ll go,” she said'), '“I’ll go,” she said');
  assert.equal(first('“W', 'hen will they come?”'), '“When will they come?”');
});

test('a long part is divided by the chapters under it, a short one stays whole; two chapters on one page part at the title', () => {
  const words = (name: string, n: number) => Array.from({ length: n / 10 }, (_, i) => line(`${name} ${i} one two three four five six seven end.`, 90 + (i % 30) * 14, { right: 200 }));
  const long = (name: string) => words(name, 4500);
  const pages = [
    page([line('THE FIRST PART', 60, { size: 18 }), ...words('preamble', 100)]),
    page([line('Creators', 60, { size: 14 }), ...long('alpha')]),
    page([line('Copyists', 60, { size: 14 }), ...long('beta')]),
    page([line('The Second Part', 60, { size: 18 }), ...words('gamma', 200)]),
    page([...words('delta', 100), line('Epilogue', 500, { size: 14 }), line('It was over.', 530, { right: 160 })]),
  ];
  const marks = [
    { title: 'The First Part', page: 0, level: 0 }, { title: 'Creators', page: 1, level: 1 }, { title: 'Copyists', page: 2, level: 1 },
    { title: 'The Second Part', page: 3, level: 0 }, { title: 'One', page: 3, level: 1 }, { title: 'Two', page: 4, level: 1 },
    { title: 'Epilogue', page: 4, level: 0 },
  ];
  const { chapters } = pdfToSource({ pages, marks }, 'x');
  assert.deepEqual(chapters.map(c => c.title), ['The First Part', 'Creators', 'Copyists', 'The Second Part', 'Epilogue']);
  assert.match(chapters[3].text, /delta 9 /);
  assert.equal(chapters[4].text, 'It was over.');
});

test('without bookmarks the book\'s own contents page makes no chapters', () => {
  const contents = page([line('Contents', 60), ...['One', 'Two', 'Three', 'Four'].map((n, i) => line(`Chapter ${n} . . . . . . ${i * 20 + 5}`, 90 + i * 14))]);
  const chapter = (n: string) => page([line(`Chapter ${n}`, 60, { size: 16, right: 150 }), ...body([`Text of ${n} that goes on for a while in the book`, 'and ends here in the second line.'])]);
  const { chapters } = pdfToSource({ pages: [contents, chapter('One'), chapter('Two'), chapter('Three'), chapter('Four')], marks: [] }, 'x');
  assert.deepEqual(chapters.map(c => c.title), ['Chapter One', 'Chapter Two', 'Chapter Three', 'Chapter Four']);
});
