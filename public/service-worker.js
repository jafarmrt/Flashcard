// Offline support for Lingua Cards.
//  - Pages: the network first, but after a few seconds (a slow or filtered
//    connection) the saved copy of the app opens instead.
//  - The saved copy is replaced only once every file the new page needs is
//    saved too, so what is saved always opens offline.
//  - Built files under /assets/ have a hash in their name and never change,
//    so they come from the cache once saved.
//  - The API and other sites are never cached.
// Change VERSION when this file changes so old caches are removed.

const VERSION = 'v6'; // v6: a page is saved together with its files
const SHELL_CACHE = `lc-shell-${VERSION}`;
// Not versioned: these files never change under one name, and dropping them
// with an update of this file left screens that no longer opened offline.
const ASSET_CACHE = 'lc-assets-v5';
const SHELL_URLS = ['/', '/index.html', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg'];
const NAVIGATION_TIMEOUT_MS = 3500;
const MAX_ASSETS = 120; // two versions of the app's files (about 40 each) and the fonts

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL_URLS))
      // The first page loaded its files before this worker was there to save
      // them: without this the app did not open offline until its second visit.
      .then(async () => saveFiles(await shellAssets()))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(n => n !== SHELL_CACHE && n !== ASSET_CACHE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Only complete, same-origin answers are worth keeping.
const cacheable = response => response && response.ok && response.type === 'basic';

// The built files a page names: its script, styles and preloads, and the
// list of its other screens (vite.config.ts `offlineFiles`). Without them
// the app cannot open, or a screen of it cannot, offline.
const assetsIn = html =>
  new Set(Array.from(html.matchAll(/["'](\/assets\/[^"'?#]+)/g), m => new URL(m[1], self.location.origin).href));

const shellAssets = async () => {
  const cache = await caches.open(SHELL_CACHE);
  const saved = await cache.match('/index.html');
  return saved ? assetsIn(await saved.text()) : new Set();
};

// A server that answers an unknown path with the app's page would have that
// page saved as a script.
const isAsset = response => cacheable(response) && !/text\/html/.test(response.headers.get('content-type') || '');

// Files on their way, until they are saved: the page and `saveFiles` often
// want the same one at the same moment, and it is downloaded once.
const loading = new Map();
const load = url => {
  let running = loading.get(url);
  if (!running) {
    const response = fetch(url);
    const saved = response.then(async answer => {
      if (!isAsset(answer)) throw new Error(`Not saved: ${url}`);
      const cache = await caches.open(ASSET_CACHE);
      await cache.put(url, answer.clone());
    });
    saved.catch(() => {}).then(() => loading.delete(url));
    running = { response, saved };
    loading.set(url, running);
  }
  return running;
};

// Saves the files not saved yet, a few at a time; rejects when one cannot
// be had. Those saved until then stay, so the next try goes on from there.
const saveFiles = async urls => {
  const cache = await caches.open(ASSET_CACHE);
  const waiting = Array.from(urls);
  const work = async () => {
    for (let url = waiting.shift(); url; url = waiting.shift()) {
      if (!(await cache.match(url))) await load(url).saved;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
};

// Keeps a page for offline use, after its files. It was saved at once: a
// page that came too late to be shown (a slow connection, just after an
// update) replaced the saved one while its files had never been asked for,
// and the next open without a connection was an empty screen.
const savePage = async response => {
  const copy = response.clone();
  await saveFiles(assetsIn(await response.text()));
  const cache = await caches.open(SHELL_CACHE);
  await cache.put('/index.html', copy);
  await trim(await caches.open(ASSET_CACHE));
};

// Removes the least recently used files over the limit. It used to remove
// the oldest saved ones, and the main bundle is saved first: after enough
// fonts and chunks it was dropped and the app no longer opened offline. Now
// the start files are never removed, and a file used again moves to the
// end (touch below), so what is in use stays.
const trim = async cache => {
  const keys = await cache.keys();
  const extra = keys.length - MAX_ASSETS;
  if (extra <= 0) return;
  const keep = await shellAssets();
  const removable = keys.filter(key => !keep.has(key.url));
  for (const key of removable.slice(0, extra)) await cache.delete(key);
};

// Cache.put over an existing key updates it in place without changing its
// insertion order in cache.keys(); deleting first moves it to the end (LRU).
const touch = (request, response) =>
  caches.open(ASSET_CACHE).then(async cache => {
    await cache.delete(request);
    await cache.put(request, response);
  }).catch(() => {});

const saveCopy = (cacheName, key, response) =>
  caches.open(cacheName).then(async cache => {
    await cache.put(key, response);
  });

// Starts a network request and, in the background, saves a good answer.
// waitUntil is called at once, while the fetch event is still being handled.
const fetchAndSave = (event, save) => {
  const network = fetch(event.request);
  event.waitUntil(network.then(response => (cacheable(response) ? save(response.clone()) : null)).catch(() => {}));
  return network;
};

const page = async event => {
  const network = fetchAndSave(event, savePage);
  const timeout = new Promise(resolve => setTimeout(resolve, NAVIGATION_TIMEOUT_MS));
  const first = await Promise.race([network.catch(() => null), timeout]);
  if (first && first.ok) return first;
  return (await caches.match('/index.html')) || first || network;
};

const asset = async event => {
  const { request } = event;
  const saved = await caches.match(request, { cacheName: ASSET_CACHE });
  if (saved) {
    event.waitUntil(touch(request, saved.clone()));
    return saved;
  }
  const { response, saved: saving } = load(request.url);
  event.waitUntil(saving.then(async () => trim(await caches.open(ASSET_CACHE))).catch(() => {}));
  // A copy: another request may be waiting for the same answer.
  return (await response).clone();
};

// Icons and the manifest: answer from the cache, refresh it in the background.
const staleWhileRevalidate = async event => {
  const network = fetchAndSave(event, response => saveCopy(SHELL_CACHE, event.request, response));
  return (await caches.match(event.request)) || network;
};

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(page(event));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(asset(event));
  } else if (SHELL_URLS.includes(url.pathname) && url.pathname !== '/' && url.pathname !== '/index.html') {
    event.respondWith(staleWhileRevalidate(event));
  }
});
