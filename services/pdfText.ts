// File: /services/pdfText.ts
// A PDF's text as a book's paragraphs. pdf.js (services/pdfImport) gives the
// pieces of text on each page with their places and sizes; this file makes
// lines of them, takes away what belongs to the page and not to the book
// (running headers and footers, page numbers, footnotes, note markers),
// mends words broken at the end of a line, and joins lines into
// paragraphs, also across pages. Then chapters: from the PDF's own
// contents (its bookmarks) or from headings such as "Chapter 3".
//
// Pure and synchronous: tested without pdf.js (tests/pdfText.test.ts).

import type { ChapterInput } from './library';
import { isChapterHeading, splitLongChapters, splitTextIntoChapters, type ImportedSource } from './importers';

// A piece of text as pdf.js places it: `y` is its baseline from the page's
// bottom, `size` its font size, all in PDF points.
export interface PdfItem { str: string; x: number; y: number; width: number; size: number }
// A line of a page: `top` is from the page's top.
export interface PdfLine { text: string; x: number; right: number; top: number; size: number }
export interface PdfPage { lines: PdfLine[]; width: number; height: number }
// An entry of the PDF's contents: its title and the page (from 0) it opens.
export interface PdfMark { title: string; page: number }
export interface PdfBook { pages: PdfPage[]; marks: PdfMark[]; title?: string; author?: string }
export interface PdfParagraph { page: number; text: string; heading?: boolean }

const LIGATURES: Record<string, string> = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st' };

// Ligatures as letters ("ﬁnd" was not the word "find"), the typographic
// hyphens (U+2010, U+2011) as "-", no stray control characters, single
// spaces. A soft hyphen (U+00AD) is dropped inside a line and kept at its
// end, where it says the word goes on in the next line (joinLines).
export const cleanPdfText = (text: string): string =>
  text
    .replace(/[\uFB00-\uFB06]/g, ch => LIGATURES[ch] || ch)
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\u00ad(?!$)/g, '');

// A note marker (a small raised number or sign) is not a word of the text.
const MARKER = /^[\s\d*†‡§¹²³⁴⁵⁶⁷⁸⁹⁰]+$/;

// The size most of a set of pieces is written in, by characters.
const dominantSize = (items: { text?: string; str?: string; size: number }[]): number => {
  const count = new Map<number, number>();
  for (const it of items) {
    const size = Math.round(it.size * 2) / 2;
    count.set(size, (count.get(size) || 0) + (it.text ?? it.str ?? '').length);
  }
  let best = 0;
  let most = -1;
  for (const [size, n] of count) if (n > most || (n === most && size > best)) { best = size; most = n; }
  return best;
};

// The page's pieces as lines, top to bottom. Pieces whose baselines are
// close (a raised note marker included) are one line; within it they go
// left to right, with a space where pdf.js left a gap and no space
// character.
const rowsToLines = (items: PdfItem[], height: number): PdfLine[] => {
  const sorted = items.filter(i => i.str.length > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; size: number; items: PdfItem[] }[] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - it.y) <= 0.45 * Math.max(row.size, it.size, 1)) {
      row.items.push(it);
      if (it.size > row.size) { row.size = it.size; row.y = it.y; }
    } else {
      rows.push({ y: it.y, size: it.size, items: [it] });
    }
  }
  const lines: PdfLine[] = [];
  for (const row of rows) {
    const size = dominantSize(row.items);
    // A marker is small, or a little smaller and raised above the line
    // (a <sup> is drawn at about 80 % of the text's size).
    const marker = (it: PdfItem) => MARKER.test(it.str)
      && (it.size <= 0.75 * size || (it.size <= 0.9 * size && it.y - row.y >= 0.2 * size));
    const kept = row.items.filter(it => !marker(it)).sort((a, b) => a.x - b.x);
    let text = '';
    let end = -Infinity;
    for (const it of kept) {
      const gap = it.x - end;
      if (text && gap > 0.12 * size && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      text += it.str;
      end = Math.max(end, it.x + it.width);
    }
    const clean = cleanPdfText(text);
    if (!clean || kept.length === 0) continue;
    lines.push({
      text: clean,
      x: Math.min(...kept.map(it => it.x)),
      right: Math.max(...kept.map(it => it.x + it.width)),
      top: height - row.y,
      size,
    });
  }
  return lines.sort((a, b) => a.top - b.top);
};

// Where a page in two columns divides: a band down its middle third that
// almost no piece of text crosses (a title or a running header across the
// page may), with text on both sides. Without this, the two columns' lines
// (on the same baselines) were read across, one into the other.
export const columnGutter = (items: PdfItem[], width: number): number | null => {
  const text = items.filter(i => i.str.trim());
  if (text.length < 8 || width <= 0) return null;
  const step = 2;
  const bins = new Array(Math.ceil(width / step)).fill(0);
  for (const it of text) {
    for (let b = Math.max(0, Math.floor(it.x / step)); b <= Math.min(bins.length - 1, Math.floor((it.x + it.width) / step)); b++) bins[b]++;
  }
  const size = dominantSize(text) || 10;
  const from = Math.floor((width * 0.3) / step);
  const to = Math.ceil((width * 0.7) / step);
  const crossing = Math.max(1, Math.floor(0.1 * text.length));
  // The widest run of (almost) empty bins in the middle.
  let best: { start: number; length: number } | null = null;
  for (let b = from; b <= to; b++) {
    if (bins[b] > crossing) continue;
    let e = b;
    while (e + 1 <= to && bins[e + 1] <= crossing) e++;
    if (!best || e - b + 1 > best.length) best = { start: b, length: e - b + 1 };
    b = e;
  }
  if (!best || best.length * step < 1.2 * size) return null;
  const x = (best.start + best.length / 2) * step;
  const left = text.filter(i => i.x + i.width <= x).length;
  const right = text.filter(i => i.x >= x).length;
  return left >= 0.25 * text.length && right >= 0.25 * text.length ? x : null;
};

// A page's pieces as lines, in reading order: on a page in two columns, the
// left column, then the right; a line across both (a chapter's title) goes
// where it stands, before the columns or after them.
export const linesOfItems = (items: PdfItem[], height: number, width = 0): PdfLine[] => {
  const gutter = columnGutter(items, width);
  if (gutter === null) return rowsToLines(items, height);
  const left = rowsToLines(items.filter(i => i.x + i.width <= gutter), height);
  const right = rowsToLines(items.filter(i => i.x >= gutter), height);
  const across = rowsToLines(items.filter(i => i.x < gutter && i.x + i.width > gutter), height);
  const columnsTop = Math.min(left[0]?.top ?? Infinity, right[0]?.top ?? Infinity);
  return [
    ...across.filter(l => l.top < columnsTop),
    ...left,
    ...right,
    ...across.filter(l => l.top >= columnsTop),
  ];
};

// --- What belongs to the page, not the book ---

// "12", "- 12 -", "Page 12", "12 of 300", "xiv": a page number alone.
export const isPageNumber = (text: string): boolean =>
  /^[-–—\s|[(]*(?:page\s+)?(?:\d{1,4}|[ivxlc]{1,7})(?:\s+of\s+\d{1,4})?[-–—\s|\])]*$/i.test(text.trim());

// A running header or footer is known by its words, whatever its page
// number and wherever it stands: "12 THE OLD HARBOR" on a left page and
// "THE OLD HARBOR 13" on a right one are one header.
const furnitureKey = (text: string): string =>
  text.toLowerCase()
    .replace(/\b[ivxlc]{1,7}\b/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .trim();
const exactKey = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim();

// Lines at a page's edges (its first two and last two) are where headers,
// footers and page numbers sit.
const EDGE_LINES = 2;
// A line at the edge of this many pages, the same each time, is a running
// header or footer.
const REPEATS = 3;

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

// The size of the book's text: the size most of its characters are in.
export const bodySize = (pages: PdfPage[]): number => dominantSize(pages.flatMap(p => p.lines)) || 10;

// The pages without headers, footers, page numbers and footnotes. A line
// bigger than the text (a chapter's title) is never taken for a header.
export const withoutPageFurniture = (pages: PdfPage[], body: number = bodySize(pages)): PdfPage[] => {
  const edges = (p: PdfPage) => {
    const n = p.lines.length;
    return new Set(p.lines.map((_, i) => i).filter(i => i < EDGE_LINES || i >= n - EDGE_LINES));
  };
  const seen = new Map<string, number>();
  const seenExact = new Map<string, number>();
  pages.forEach(p => {
    const keys = new Set<string>();
    const exact = new Set<string>();
    for (const i of edges(p)) {
      const key = furnitureKey(p.lines[i].text);
      if (key) keys.add(key);
      exact.add(exactKey(p.lines[i].text));
    }
    keys.forEach(k => seen.set(k, (seen.get(k) || 0) + 1));
    exact.forEach(k => seenExact.set(k, (seenExact.get(k) || 0) + 1));
  });
  // A line such as "Chapter 3" is a header only when the very same line
  // comes back (the chapter's name over its pages); "Chapter 3" and
  // "Chapter 4" at the tops of two chapters are their titles.
  const repeated = (text: string) => (isChapterHeading(text)
    ? (seenExact.get(exactKey(text)) || 0)
    : (seen.get(furnitureKey(text)) || 0)) >= REPEATS;
  const small = (l: PdfLine) => l.size < 1.15 * body;

  return pages.map(p => {
    const edge = edges(p);
    let lines = p.lines.filter((l, i) => {
      if (!edge.has(i) || !small(l)) return true;
      if (isPageNumber(l.text)) return false;
      return !(furnitureKey(l.text) && repeated(l.text) && l.text.split(/\s+/).length <= 12);
    });
    // Footnotes: smaller lines under the last line of the text (a page all
    // in small print, such as an appendix, keeps its lines).
    const bodyTops = lines.filter(l => l.size >= 0.9 * body).map(l => l.top);
    if (bodyTops.length) {
      const lastBody = Math.max(...bodyTops);
      lines = lines.filter(l => !(l.top > lastBody && l.size <= 0.85 * body));
    }
    return { ...p, lines };
  });
};

// --- Lines into paragraphs ---

// Words that keep their hyphen at a line's end: "well-" + "known" is
// "well-known", while "con-" + "tinue" is "continue".
const KEEP_HYPHEN = new Set([
  'self', 'well', 'ill', 'half', 'all', 'ex', 'non', 'anti', 'co', 'post', 'pre', 'so', 'long', 'short', 'high', 'low',
  'far', 'near', 'old', 'new', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'twenty',
  'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'father', 'mother', 'brother', 'sister',
  'son', 'daughter', 'great', 'first', 'second', 'third', 'part', 'full', 'cross', 'mid', 'off', 'out', 'up', 'down',
]);

// Two lines of one paragraph, joined: a word broken at the line's end is
// made whole again.
export const joinLines = (a: string, b: string): string => {
  if (!a) return b;
  if (!b) return a;
  if (a.endsWith('\u00ad')) return a.slice(0, -1) + b; // a soft hyphen: always one word
  const broken = /([A-Za-z]+)-$/.exec(a);
  if (broken && /^[a-z]/.test(b)) {
    const last = broken[1].toLowerCase();
    return KEEP_HYPHEN.has(last) || /-[A-Za-z]+-$/.test(a) ? a + b : a.slice(0, -1) + b;
  }
  if (/[—–]$/.test(a) || /^[—–]/.test(b)) return a + b;
  return `${a} ${b}`;
};

const ENDS_SENTENCE = /[.?!…:]["'”’)\]]*$/;

// The pages' lines as paragraphs. A new paragraph starts after a wider
// gap, at an indented line, after a short line that ends a sentence, and
// around a heading (a line bigger than the text). A paragraph runs on to
// the next page unless it ended a sentence there and the next page does
// not go on in lower case.
export const pdfParagraphs = (pages: PdfPage[], body: number = bodySize(pages)): PdfParagraph[] => {
  // The usual distance between two lines, over the whole book: a page with
  // a few lines has too few to tell a paragraph's gap from a line's.
  const gaps: number[] = [];
  for (const page of pages) {
    for (let i = 1; i < page.lines.length; i++) {
      const a = page.lines[i - 1];
      const b = page.lines[i];
      const g = b.top - a.top;
      if (g > 0 && a.size >= 0.9 * body && a.size <= 1.1 * body && b.size >= 0.9 * body && b.size <= 1.1 * body) gaps.push(g);
    }
  }
  const lineGap = median(gaps) || body * 1.3;
  const out: PdfParagraph[] = [];
  let open: PdfParagraph | null = null;
  const close = () => { if (open && open.text.trim()) out.push(open); open = null; };

  pages.forEach((page, pageIndex) => {
    const lines = page.lines;
    const bodyLines = lines.filter(l => l.size >= 0.9 * body && l.size <= 1.1 * body);
    const margin = bodyLines.length ? Math.min(...bodyLines.map(l => l.x)) : 0;
    const fullRight = bodyLines.length ? median(bodyLines.map(l => l.right)) : page.width;
    const indented = (l: PdfLine) => l.x - margin > 0.9 * body && l.x - margin < 0.3 * page.width;

    lines.forEach((line, i) => {
      const heading = line.size >= 1.2 * body;
      const prev = i > 0 ? lines[i - 1] : null;
      if (heading) {
        // Lines of one heading (a long title on two lines) stay together.
        if (open?.heading && prev && prev.size >= 1.2 * body && line.top - prev.top < 2 * line.size) {
          open.text = joinLines(open.text, line.text);
          return;
        }
        close();
        open = { page: pageIndex, text: line.text, heading: true };
        return;
      }
      let fresh: boolean;
      if (!prev) {
        // The first line of a page: the paragraph before goes on, unless it
        // ended a sentence and this line does not go on in lower case.
        fresh = !open || !!open.heading || (ENDS_SENTENCE.test(open.text) && !/^[a-z]/.test(line.text));
      } else {
        const gap = line.top - prev.top;
        fresh = !!open?.heading
          || gap > 1.6 * lineGap
          || (indented(line) && !(indented(prev) && Math.abs(prev.x - line.x) < 1))
          || (prev.right < fullRight - 3 * body && ENDS_SENTENCE.test(prev.text));
      }
      if (fresh || !open) {
        close();
        open = { page: pageIndex, text: line.text };
      } else {
        open.text = joinLines(open.text, line.text);
      }
    });
  });
  close();
  return out;
};

// A PDF made of pictures of pages (a scan) has little or no text to read.
export const looksScanned = (pages: PdfPage[]): boolean => {
  if (pages.length === 0) return true;
  const chars = pages.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.text.length, 0), 0);
  return chars / pages.length < 40;
};

// --- The book ---

export class PdfImportError extends Error {}

const asText = (paragraphs: PdfParagraph[]) => paragraphs.map(p => p.text).join('\n\n');

// Chapters from the PDF's own contents: each entry from its page to the
// next entry's page. What comes before the first entry is the opening.
export const chaptersFromMarks = (paragraphs: PdfParagraph[], marks: PdfMark[]): ChapterInput[] => {
  const starts = [...marks].sort((a, b) => a.page - b.page).filter((m, i, all) => i === 0 || m.page !== all[i - 1].page);
  const chapters: ChapterInput[] = [];
  const opening = paragraphs.filter(p => p.page < (starts[0]?.page ?? Infinity));
  if (opening.length) chapters.push({ title: 'Opening', text: asText(opening) });
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.toLowerCase().replace(/[^a-z0-9]+/g, '');
  starts.forEach((mark, i) => {
    const until = starts[i + 1]?.page ?? Infinity;
    const title = cleanPdfText(mark.title) || `Chapter ${i + 1}`;
    const own = paragraphs.filter(p => p.page >= mark.page && p.page < until);
    // The chapter's title over its first page is its name, not its text.
    if (own[0]?.heading && same(own[0].text, title)) own.shift();
    const text = asText(own);
    if (text.trim()) chapters.push({ title, text });
  });
  return chapters;
};

// The book to bring into the library, from pages `from` to `to` (1-based,
// as the reader counts them). Chapters come from the PDF's contents when it
// has at least two entries in those pages, else from headings in the text.
export const pdfToSource = (book: PdfBook, fallbackTitle: string, range?: { from: number; to: number }): ImportedSource => {
  const from = Math.max(1, Math.min(range?.from ?? 1, book.pages.length));
  const to = Math.max(from, Math.min(range?.to ?? book.pages.length, book.pages.length));
  const pages = book.pages.slice(from - 1, to);
  if (looksScanned(pages)) {
    throw new PdfImportError('این PDF متن ندارد؛ احتمالاً از روی کاغذ اسکن شده است. فعلاً فقط PDFهایی خوانده می‌شوند که متنشان را بتوان انتخاب و کپی کرد.');
  }
  const body = bodySize(pages);
  const paragraphs = pdfParagraphs(withoutPageFurniture(pages, body), body).map(p => ({ ...p, page: p.page + from - 1 }));
  const marks = book.marks.filter(m => m.page >= from - 1 && m.page <= to - 1);
  const chapters = marks.length >= 2 ? chaptersFromMarks(paragraphs, marks) : splitTextIntoChapters(asText(paragraphs));
  const parts = splitLongChapters(chapters);
  return {
    kind: parts.length > 1 ? 'book' : 'text',
    title: cleanPdfText(book.title || '') || fallbackTitle,
    ...(book.author && cleanPdfText(book.author) ? { author: cleanPdfText(book.author) } : {}),
    chapters: parts,
  };
};
