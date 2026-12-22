import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, openTab, register, test } from './helpers';

const NEXT = 'index-nextversion.js';

// The app behind a small server that can publish "the next version" (the
// main file under another name, as a build gives it) and be slow with the
// page, and that counts the files asked for.
async function deployable(target: string) {
  const state = { published: false, pageDelayMs: 0, brokenFile: false, asked: [] as string[] };
  let main = '';
  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/assets/')) state.asked.push(url);
    if (state.brokenFile && url.includes(NEXT)) { res.writeHead(503); res.end(); return; }
    const up = http.request(new URL(url.replace(NEXT, main), target), { method: req.method, headers: { ...req.headers, 'accept-encoding': 'identity' } }, answer => {
      const parts: Buffer[] = [];
      answer.on('data', d => parts.push(d));
      answer.on('end', () => {
        let body = Buffer.concat(parts);
        const headers = { ...answer.headers };
        const isPage = String(headers['content-type']).includes('text/html');
        if (isPage) {
          const html = body.toString();
          main = /\/assets\/(index-[\w-]+\.js)"><\/script>/.exec(html)?.[1] || main;
          if (state.published) body = Buffer.from(html.replaceAll(main, NEXT));
          delete headers.etag;
          delete headers['last-modified'];
        }
        headers['content-length'] = String(body.length);
        setTimeout(() => { res.writeHead(answer.statusCode || 500, headers); res.end(body); }, isPage ? state.pageDelayMs : 0);
      });
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return { state, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

const mainFile = (page: Page) => page.evaluate(() => (document.querySelector('script[type=module]') as HTMLScriptElement).src.split('/').pop());
// The main file of the page kept for offline use.
const keptMain = (page: Page) => page.evaluate(async () => {
  const kept = await caches.match('/index.html');
  return kept ? /\/assets\/(index-[\w-]+\.js)"><\/script>/.exec(await kept.text())?.[1] : undefined;
});

test('the app opens offline after its first visit, and after a slow open that met a new version', async ({ page, context, baseURL }) => {
  const site = await deployable(baseURL!);
  try {
    // register() opens "/" on the site in front of the app.
    const goto = page.goto.bind(page);
    page.goto = (url, options) => goto(new URL(url, site.origin).href, options);
    const name = await register(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText(`سلام ${name}`)).toBeVisible();
    const first = await mainFile(page);
    await context.setOffline(false);

    // A new version is out and one of its files cannot be had: the saved
    // page is shown (the new one takes too long) and stays the saved one.
    site.state.published = true;
    site.state.pageDelayMs = 4500;
    site.state.brokenFile = true;
    await page.reload();
    await expect(page.getByText(`سلام ${name}`)).toBeVisible();
    expect(await mainFile(page)).toBe(first);
    await expect.poll(() => site.state.asked.some(url => url.includes(NEXT))).toBe(true);
    await page.waitForTimeout(500);
    expect(await keptMain(page)).toBe(first);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText(`سلام ${name}`)).toBeVisible();
    await context.setOffline(false);

    // The same slow open with every file there: kept whole, and the next
    // open without a connection is the new version, with its other screens.
    site.state.brokenFile = false;
    await page.reload();
    await expect(page.getByText(`سلام ${name}`)).toBeVisible();
    await expect.poll(() => keptMain(page), { timeout: 15_000 }).toBe(NEXT);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText(`سلام ${name}`)).toBeVisible();
    expect(await mainFile(page)).toBe(NEXT);
    await openTab(page, 'کتابخانه');
    await expect(page.getByPlaceholder('مثلاً فصل اول کتاب')).toBeVisible();
    await openTab(page, 'واژه‌ها');
    await expect(page.getByRole('heading', { name: 'واژه‌ها و دسته‌ها' })).toBeVisible();
  } finally {
    site.close();
  }
});
