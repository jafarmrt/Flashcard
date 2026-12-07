// A small PDF written by hand for the checks: pages of Helvetica lines at
// given places, an optional contents (bookmarks) and a title. Enough for
// pdf.js to read like a book's PDF, with no binary file in the repository.

export interface FixtureLine { text: string; x: number; y: number; size: number }
export interface FixtureOptions { outline?: { title: string; page: number }[]; title?: string; width?: number; height?: number }

const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

export function makePdf(pages: FixtureLine[][], options: FixtureOptions = {}): Buffer {
  const width = options.width ?? 400;
  const height = options.height ?? 600;
  const objects: string[] = []; // body of object n at index n - 1
  const add = (body: string) => { objects.push(body); return objects.length; };
  const catalog = add(''); // filled in last
  const pagesObj = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pageIds: number[] = [];
  for (const lines of pages) {
    const stream = lines.map(l => `BT /F1 ${l.size} Tf 1 0 0 1 ${l.x} ${l.y} Tm (${escape(l.text)}) Tj ET`).join('\n');
    const content = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let outlines = '';
  if (options.outline?.length) {
    const root = add('');
    const ids = options.outline.map(() => add(''));
    options.outline.forEach((entry, i) => {
      objects[ids[i] - 1] = `<< /Title (${escape(entry.title)}) /Parent ${root} 0 R`
        + (i > 0 ? ` /Prev ${ids[i - 1]} 0 R` : '') + (i < ids.length - 1 ? ` /Next ${ids[i + 1]} 0 R` : '')
        + ` /Dest [${pageIds[entry.page]} 0 R /XYZ 0 ${height} 0] >>`;
    });
    objects[root - 1] = `<< /Type /Outlines /First ${ids[0]} 0 R /Last ${ids[ids.length - 1]} 0 R /Count ${ids.length} >>`;
    outlines = ` /Outlines ${root} 0 R`;
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R${outlines} >>`;
  const info = options.title ? add(`<< /Title (${escape(options.title)}) >>`) : 0;

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${info ? ` /Info ${info} 0 R` : ''} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
