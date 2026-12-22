import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Writes into the page the names of the files its other screens need, so
// that the service worker (public/service-worker.js) saves them along with
// it. PDF reading (1.8 MB) is left out: it is loaded when a PDF is picked.
const offlineFiles = (): Plugin => ({
  name: 'offline-files',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_html, ctx) {
      const files = Object.values(ctx.bundle || {}).filter(file => (file.type === 'chunk'
        ? !file.isEntry && !file.moduleIds.some(id => id.includes('pdfjs-dist'))
        : /\.css$|-(latin|arabic)-wght-[^/]*\.woff2$/.test(file.fileName)));
      return [{
        tag: 'script',
        attrs: { type: 'application/json', id: 'offline-files' },
        children: JSON.stringify(files.map(file => `/${file.fileName}`).sort()),
        injectTo: 'body',
      }];
    },
  },
});

// No API keys are defined for the browser: AI calls go through the server.
export default defineConfig({
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
    // The dev server must never hand out the session secret or user data.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '.session_secret', '.data_store.json', '*.tmp'] },
  },
  plugins: [react(), offlineFiles()],
  build: {
    rollupOptions: {
      output: {
        // React and Dexie change only when they are upgraded: in a file of
        // their own, a new version of the app does not make the phone fetch
        // them again.
        manualChunks: id => (/node_modules[\\/](react|react-dom|scheduler|dexie)[\\/]/.test(id) ? 'vendor' : undefined),
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
