// Shared steps for the end-to-end checks.
import { test as base, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

// Services outside the app (the free dictionary and its health check) are
// answered here, so a check never depends on them: in CI the free
// dictionary's health check failed with 503 and that console error failed
// the run. The meaning is made up and always the same.
export async function fakeOutsideServices(target: Page | BrowserContext): Promise<void> {
  await target.route('**/api/proxy', async route => {
    const body = route.request().postDataJSON() || {};
    if (body.action === 'ping-free-dict') return route.fulfill({ json: { message: 'pong' } });
    if (body.action === 'dictionary-lookup' || body.action === 'free-enrich') {
      return route.fulfill({ json: {
        found: true, headword: body.word || body.term, pronunciation: '/ˈhɑːrbər/', partOfSpeech: 'noun',
        definitions: ['a place where boats stay'], examples: [], translation: 'بندر', collocations: [],
      } });
    }
    if (body.action === 'free-translate') return route.fulfill({ json: { translation: 'بندر' } });
    return route.continue();
  });
}

// The checks' `test`: every page's context has the outside services faked.
export const test = base.extend({
  // (Playwright calls the second argument `use`; named otherwise so the
  // React hooks lint does not take it for a hook.)
  context: async ({ context }, provide) => {
    await fakeOutsideServices(context);
    await provide(context);
  },
});
export { expect };

export const PASSWORD = 'long-enough-password-1';

// A name no earlier run used: the data folder is kept between runs.
export const newUsername = () => `e2e${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

export async function register(page: Page, username = newUsername()): Promise<string> {
  await page.goto('/');
  await page.getByText('حساب نداری؟ ساخت حساب تازه').tap();
  await page.fill('input[placeholder="username"]', username);
  await page.fill('input[type="password"]', PASSWORD);
  await page.getByRole('button', { name: 'ساخت حساب', exact: true }).tap();
  await expect(page.getByText(`سلام ${username}`)).toBeVisible();
  return username;
}

export async function signIn(page: Page, username: string): Promise<void> {
  await page.goto('/');
  await page.fill('input[placeholder="username"]', username);
  await page.fill('input[type="password"]', PASSWORD);
  await page.getByRole('button', { name: 'ورود به حساب', exact: true }).tap();
  await expect(page.getByText(`سلام ${username}`)).toBeVisible();
}

export const WORDS = ['harbor', 'beacon', 'glimpse', 'shiver', 'meadow', 'linger', 'wander', 'vivid', 'fragile', 'hollow', 'murmur', 'gleam', 'dusk', 'thrive'];

// Puts due cards into the signed-in account through the server, as another
// device would, then reloads so this page pulls them.
export async function seedDueCards(page: Page, count: number, extra: Record<string, unknown> = {}): Promise<void> {
  const status = await page.evaluate(async ({ words, extra }) => {
    const now = new Date().toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const cards = words.map((w, i) => ({
      id: `e2e-card-${i}`, deckId: 'e2e-deck', front: w, back: `معنی ${i}`, sourceSentence: `They saw the ${w} at once.`,
      createdAt: past, updatedAt: now, repetition: 1, easinessFactor: 2.5, interval: 2, stability: 2, dueDate: past, ...extra,
    }));
    const decks = [{ id: 'e2e-deck', name: 'E2E', createdAt: past, updatedAt: now }];
    const res = await fetch('/api/proxy', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync', since: 0, changes: { decks, cards } }),
    });
    return res.status;
  }, { words: WORDS.slice(0, count), extra });
  expect(status).toBe(200);
  await page.reload();
  await expect(page.getByText(/سلام/)).toBeVisible();
  // The greeting can show before the cards are here; a check that counted
  // the cards then got one too few.
  await expect.poll(() => countRows(page, 'flashcards')).toBeGreaterThanOrEqual(count);
}

// Rows in one of the app's IndexedDB tables on this page.
export const countRows = (page: Page, table: string): Promise<number> =>
  page.evaluate(name => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('LinguaCardsDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const req = db.transaction(name).objectStore(name).count();
      req.onsuccess = () => { db.close(); resolve(req.result); };
      req.onerror = () => reject(req.error);
    };
  }), table);

// Each card's meetings in the books on this page (services/meetings).
export const meetings = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate(() => new Promise<Record<string, unknown>>(resolve => {
    const open = indexedDB.open('LinguaCardsDB');
    open.onsuccess = () => {
      const db = open.result;
      const req = db.transaction('occurrences').objectStore('occurrences').getAll();
      req.onsuccess = () => { db.close(); resolve(Object.fromEntries(req.result.map((o: any) => [o.cardId, o.met]))); };
    };
  }));

// Console errors and uncaught exceptions on a page; a test ends by checking
// it is empty. The test server has no AI key, so the app's own report of
// that (and the 400 behind it) is expected and left out.
const NO_AI_KEY = /no API key|status of 400 \(Bad Request\)/;
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => {
    if (m.type() === 'error' && !NO_AI_KEY.test(m.text())) errors.push(`console: ${m.text().slice(0, 300)}`);
  });
  return errors;
}

// The middle of `target` is on the screen and nothing lies over it.
export async function expectOnScreen(target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  await expect.poll(() => target.evaluate(el => {
    const box = el.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return !!top && (el === top || el.contains(top));
  })).toBe(true);
}

export async function openTab(page: Page, label: 'امروز' | 'کتابخانه' | 'واژه‌ها' | 'من'): Promise<void> {
  await page.locator('nav').last().getByText(label, { exact: true }).tap();
}
