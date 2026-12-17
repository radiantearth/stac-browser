/**
* Downloads through JavaScript, which are used for assets and links that need a
* request method other than GET, custom headers or header credentials.
*/
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { configureBrowser, submitApiKey, waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const ROOT_URL = 'https://stac.example/catalog.json';
const ITEM_URL = 'https://stac.example/item.json';
const HREF = 'https://stac.example/data.nc';

async function openDownload(page, worker, asset, config = {}) {
  await configureBrowser(page, { catalogUrl: ROOT_URL, ...config });
  const catalog = new StaticCatalog({ url: ROOT_URL });
  const item = catalog.addItem({ url: ITEM_URL });
  item.data.assets.data = {
    href: HREF,
    type: 'application/x-netcdf',
    title: 'NetCDF Data',
    roles: ['data'],
    ...asset
  };
  await catalog.createServer(worker);
  await page.goto('/item.json');
  await waitForBrowserReady(page);
  await page.getByRole('button', { name: /netcdf data/i }).click();
  const download = page.getByRole('button', { name: /download/i }).first();
  await expect(download).toBeVisible();
  await expect(download).not.toHaveAttribute('href');
  return download;
}

function getDownloads(page) {
  return page.evaluate(() => {
    const store = document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$store;
    return Object.keys(store.state.downloads);
  });
}

test.describe('Downloads', () => {
  test('a POST download sends the body as JSON and the headers of the asset', async ({ page, worker }) => {
    const download = await openDownload(page, worker, { method: 'POST', body: { foo: 'bar' }, headers: { 'X-Asset': 'a' } });
    const requests = [];
    await worker.use(http.post(HREF, async ({ request }) => {
      requests.push({
        body: await request.text(),
        contentType: request.headers.get('content-type'),
        xAsset: request.headers.get('x-asset')
      });
      return new HttpResponse('data', { headers: { 'Content-Type': 'application/x-netcdf' } });
    }));

    await download.click();

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(JSON.parse(requests[0].body)).toEqual({ foo: 'bar' });
    expect(requests[0].contentType).toContain('application/json');
    expect(requests[0].xAsset).toBe('a');
  });

  test('a failed download shows the error description of the server', async ({ page, worker }) => {
    const download = await openDownload(page, worker, { method: 'POST', body: { foo: 'bar' } });
    await worker.use(http.post(HREF, () => HttpResponse.json({ code: 400, description: 'Invalid body from server' }, { status: 400 })));

    await download.click();

    const alert = page.locator('.global-error');
    await expect(alert).toBeVisible({ timeout: 15000 });
    await expect(alert).toContainText('Invalid body from server');
    await expect.poll(() => getDownloads(page)).toEqual([]);
  });

  test('a download that requires a login is retried after the login', async ({ page, worker }) => {
    const download = await openDownload(page, worker, { method: 'POST', body: { foo: 'bar' } }, {
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' }
    });
    const keys = [];
    await worker.use(http.post(HREF, ({ request }) => {
      const key = request.headers.get('x-api-key');
      keys.push(key);
      if (key !== 'secret') {
        return HttpResponse.json({ code: 401, description: 'Unauthorized' }, { status: 401 });
      }
      return new HttpResponse('data', { headers: { 'Content-Type': 'application/x-netcdf' } });
    }));

    await download.click();
    await submitApiKey(page, 'secret');

    await expect.poll(() => keys, { timeout: 15000 }).toEqual([null, 'secret']);
  });

  test('a download sends only the credentials and the headers of the asset', async ({ page, worker }) => {
    // Browsers replace or add some headers (e.g. User-Agent, Accept-Language) before the mock server sees them,
    // so the headers are recorded where STAC Browser passes them to fetch
    await page.addInitScript((href) => {
      window.downloadHeaders = [];
      const fetch = window.fetch;
      window.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url === href) {
          const headers = new Headers(input instanceof Request ? input.headers : undefined);
          new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
          window.downloadHeaders.push(Object.fromEntries(headers.entries()));
        }
        return fetch(input, init);
      };
    }, HREF);
    const download = await openDownload(page, worker, { headers: { 'X-Asset': 'a' } }, {
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' }
    });
    await worker.use(http.get(HREF, ({ request }) => {
      if (request.headers.get('x-api-key') !== 'secret') {
        return HttpResponse.json({ code: 401, description: 'Unauthorized' }, { status: 401 });
      }
      return new HttpResponse('data', { headers: { 'Content-Type': 'application/x-netcdf' } });
    }));

    await download.click();
    await submitApiKey(page, 'secret');

    await expect.poll(() => page.evaluate(() => window.downloadHeaders.length), { timeout: 15000 }).toBe(2);
    const headers = await page.evaluate(() => window.downloadHeaders[1]);
    expect(headers).toEqual({ 'accept': '*/*', 'x-api-key': 'secret', 'x-asset': 'a' });
  });

  test('a download retried after a login is tracked under the URL with the credentials', async ({ page, worker }) => {
    const download = await openDownload(page, worker, { method: 'POST', body: { foo: 'bar' } }, {
      authConfig: { type: 'apiKey', in: 'query', name: 'key' }
    });
    await worker.use(http.post(HREF, ({ request }) => {
      if (new URL(request.url).searchParams.get('key') !== 'secret') {
        return HttpResponse.json({ code: 401, description: 'Unauthorized' }, { status: 401 });
      }
      return new HttpResponse('data', { headers: { 'Content-Type': 'application/x-netcdf' } });
    }));
    // The download button finds its download by the URL (with credentials),
    // but MSW can't keep a download running long enough to check the button itself
    await page.evaluate(() => {
      const store = document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$store;
      window.streamedDownloads = [];
      store.subscribe(mutation => {
        if (mutation.type === 'startDownload' && mutation.payload.fileStream) {
          window.streamedDownloads.push(mutation.payload.href);
        }
      });
    });

    await download.click();
    await submitApiKey(page, 'secret');

    await expect.poll(() => page.evaluate(() => window.streamedDownloads), { timeout: 15000 }).toEqual([`${HREF}?key=secret`]);
    await expect.poll(() => getDownloads(page)).toEqual([]);
  });

  test('a download is saved with the file name of the server', async ({ page, worker }) => {
    const download = await openDownload(page, worker, { method: 'POST', body: { foo: 'bar' } });
    await worker.use(http.post(HREF, () => new HttpResponse('data', {
      headers: {
        'Content-Type': 'application/x-netcdf',
        'Content-Disposition': 'attachment; filename="result.nc"',
        'Access-Control-Expose-Headers': 'Content-Disposition'
      }
    })));

    const saved = page.waitForEvent('download');
    await download.click();

    expect((await saved).suggestedFilename()).toBe('result.nc');
    await expect.poll(() => getDownloads(page)).toEqual([]);
    await expect(page.locator('.global-error')).toHaveCount(0);
  });
});
