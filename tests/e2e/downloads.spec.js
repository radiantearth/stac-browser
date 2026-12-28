/**
* Downloads through JavaScript, which are used for assets and links that need a
* request method other than GET, custom headers or header credentials.
* The requests, login retries and errors are covered by tests/unit/downloads.test.js.
*/
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { configureBrowser, waitForBrowserReady } from './helpers.js';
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
