/**
* Viewers for assets (Markdown, plain text, ...) that are shown in a modal.
*/
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { configureBrowser, waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const ROOT_URL = 'https://stac.example/catalog.json';
const ITEM_URL = 'https://stac.example/item.json';

async function openViewer(page, worker, asset, handler) {
  await configureBrowser(page, { catalogUrl: ROOT_URL });
  const catalog = new StaticCatalog({ url: ROOT_URL });
  const item = catalog.addItem({ url: ITEM_URL });
  item.data.assets.data = { title: 'Data file', roles: ['data'], ...asset };
  await catalog.createServer(worker);
  await worker.use(handler);
  await page.goto('/item.json');
  await waitForBrowserReady(page);
  await page.getByRole('button', { name: /data file/i }).click();
  await page.getByRole('button', { name: 'Show content' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal).toBeVisible();
  return modal;
}

// Serves a file and answers range requests
function serveFile(url, bytes, { headers = {} } = {}) {
  const requests = [];
  const handler = http.all(url, ({ request }) => {
    const range = request.headers.get('range');
    requests.push({ method: request.method, range });
    const match = range ? range.match(/^bytes=(\d*)-(\d*)$/) : null;
    if (match) {
      const start = match[1] === '' ? Math.max(0, bytes.length - Number(match[2])) : Number(match[1]);
      const end = match[1] !== '' && match[2] !== '' ? Math.min(Number(match[2]) + 1, bytes.length) : bytes.length;
      return new HttpResponse(bytes.slice(start, end), {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${start}-${end - 1}/${bytes.length}`, 'Content-Length': String(end - start) }
      });
    }
    return new HttpResponse(request.method === 'HEAD' ? null : bytes, {
      headers: { ...headers, 'Content-Length': String(bytes.length) }
    });
  });
  return { handler, requests };
}

test.describe('File viewers', () => {
  test('renders Markdown files', async ({ page, worker }) => {
    const href = 'https://stac.example/docs/readme.md';
    const markdown = '# Title\n\n[Other](other.md)\n';
    const modal = await openViewer(page, worker, { href, type: 'text/markdown' }, serveFile(href, new TextEncoder().encode(markdown)).handler);

    await expect(modal.getByRole('heading', { name: 'Title' })).toBeVisible({ timeout: 15000 });
    await expect(modal.getByRole('link', { name: 'Other' })).toBeVisible();
  });

  test('shows an error if the file can\'t be loaded', async ({ page, worker }) => {
    const href = 'https://stac.example/missing.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain' }, http.all(href, () => new HttpResponse('Not found', { status: 404 })));

    await expect(modal.getByRole('alert')).toContainText('does not exist', { timeout: 15000 });
    await expect(modal.locator(`a[href="${href}"]`)).toContainText('Open');
  });

  test('plain text has no separate open button', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain' }, serveFile(href, new TextEncoder().encode('Hello')).handler);

    await expect(modal.getByText('Hello')).toBeVisible({ timeout: 15000 });
    await expect(page.locator(`.actions a[href="${href}"]`)).toHaveCount(0);
  });

  test('links that need headers are downloaded with the headers from the dialog', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    // Browsers add some headers before the mock server sees them, so the headers are recorded where STAC Browser passes them to fetch
    await page.addInitScript((href) => {
      window.requestHeaders = [];
      const fetch = window.fetch;
      window.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url === href) {
          const headers = new Headers(input instanceof Request ? input.headers : undefined);
          new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
          window.requestHeaders.push(headers.get('x-key'));
        }
        return fetch(input, init);
      };
    }, href);
    await configureBrowser(page, { catalogUrl: ROOT_URL });
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.links.push({ rel: 'describedby', href, type: 'text/plain', title: 'Notes', headers: { 'X-Key': 'a' } });
    await catalog.createServer(worker);
    await worker.use(serveFile(href, new TextEncoder().encode('Hello')).handler);
    await page.goto('/item.json');
    await waitForBrowserReady(page);
    await page.getByRole('link', { name: 'Notes' }).hover();
    await page.locator('.link-actions').getByRole('button', { name: 'Show content' }).click();
    const modal = page.getByRole('dialog');

    await expect(modal.getByText('Hello')).toBeVisible({ timeout: 15000 });
    const footer = modal.locator('.modal-footer');
    await expect(footer.locator(`a[href="${href}"]`)).toHaveCount(0);
    await footer.getByRole('button', { name: 'Download' }).click();
    await expect.poll(() => page.evaluate(() => window.requestHeaders), { timeout: 15000 }).toEqual(['a', 'a']);
  });

  test('plain text that needs headers keeps the download button', async ({ page, worker }) => {
    const href = 'https://stac.example/notes.txt';
    const modal = await openViewer(page, worker, { href, type: 'text/plain', headers: { 'X-Key': 'a' } }, serveFile(href, new TextEncoder().encode('Hello')).handler);

    await expect(modal.getByText('Hello')).toBeVisible({ timeout: 15000 });
    await modal.getByRole('button', { name: 'Close' }).last().click();
    await expect(page.locator('.actions').getByRole('button', { name: 'Download' })).toBeVisible();
  });
});
