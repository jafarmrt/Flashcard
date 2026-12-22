// File: /services/pdfImport.ts
// Reading a PDF in the browser with pdf.js: each page's pieces of text with
// their places and sizes, the PDF's own contents (bookmarks) and its title
// and author. What the pieces become (lines, paragraphs, chapters, and the
// page numbers, headers and footnotes that are left out) is
// services/pdfText. pdf.js is large, so this file and it are loaded only
// when a PDF is picked; the file never leaves the device.

import type { PdfBook, PdfItem, PdfMark, PdfPage } from './pdfText';
import { linesOfItems } from './pdfText';

type OutlineNode = { title: string; dest: string | unknown[] | null; items: OutlineNode[] };

export async function readPdf(data: ArrayBuffer, onPage?: (done: number, total: number) => void): Promise<PdfBook> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    verbosity: 0, // its warnings about fonts are not ours to show
    disableFontFace: true, // text only: nothing is drawn
  });
  const doc = await task.promise;
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [x0, y0, x1, y1] = page.view;
      const content = await page.getTextContent();
      const items: PdfItem[] = [];
      for (const raw of content.items) {
        if (!('str' in raw) || !raw.str) continue;
        const [a, b, c, d, e, f] = raw.transform as number[];
        // Text turned on its side (a line up the margin) is not the book's.
        if (Math.abs(b) > 0.01 * Math.abs(a) || Math.abs(c) > 0.01 * Math.abs(d)) continue;
        items.push({ str: raw.str, x: e - x0, y: f - y0, width: raw.width, size: Math.abs(d) || raw.height });
      }
      pages.push({ lines: linesOfItems(items, y1 - y0, x1 - x0), width: x1 - x0, height: y1 - y0 });
      page.cleanup();
      onPage?.(n, doc.numPages);
    }

    // The contents: the first level with more than one entry (a book's
    // contents often hang under one entry, the book's own title).
    let level = ((await doc.getOutline().catch(() => null)) || []) as OutlineNode[];
    while (level.length === 1 && level[0].items?.length) level = level[0].items;
    const marks: PdfMark[] = [];
    // With what stands under each entry (three levels at most): which of
    // them become chapters is pdfText's `chaptersFromMarks`.
    const flat = (nodes: OutlineNode[], depth: number): { node: OutlineNode; depth: number }[] =>
      nodes.flatMap(node => [{ node, depth }, ...(depth < 2 && node.items?.length ? flat(node.items, depth + 1) : [])]);
    for (const { node, depth } of flat(level, 0)) {
      try {
        const dest = typeof node.dest === 'string' ? await doc.getDestination(node.dest) : node.dest;
        const ref = Array.isArray(dest) ? dest[0] : null;
        if (ref == null) continue;
        const page = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as Parameters<typeof doc.getPageIndex>[0]);
        marks.push({ title: node.title, page, level: depth });
      } catch {
        // An entry pointing nowhere is left out.
      }
    }

    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info || {}) as { Title?: unknown; Author?: unknown };
    return {
      pages,
      marks,
      ...(typeof info.Title === 'string' ? { title: info.Title } : {}),
      ...(typeof info.Author === 'string' ? { author: info.Author } : {}),
    };
  } finally {
    await task.destroy();
  }
}
