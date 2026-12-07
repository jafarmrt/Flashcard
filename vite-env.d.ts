// Files imported as text by Vite (`import text from './FILE.md?raw'`).
declare module '*?raw' {
  const text: string;
  export default text;
}

// Files Vite hands out by address (`import url from 'pkg/file.js?url'`):
// pdf.js's worker (services/pdfImport).
declare module '*?url' {
  const url: string;
  export default url;
}
