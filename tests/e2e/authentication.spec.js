/**
 * Authentication tests.
 *
 * Baseline coverage for the global `authConfig` behavior: a request that fails
 * with 401 asks the user to log in and is retried with the credentials applied
 * as header or query parameter, and the login dialog. The retry with the
 * credentials of the methods is covered by tests/unit/authentication.test.js,
 * the buttons of assets by tests/unit/href-actions.test.js.
 */
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import {
  configureBrowser,
  hasHeader,
  hasQuery,
  mockImage,
  requireAuth,
  submitApiKey,
  waitForBrowserReady,
} from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const ROOT_URL = 'https://stac.example/catalog.json';

function createStaticCatalog() {
  return new StaticCatalog({ url: ROOT_URL });
}

// The login modal appears during the initial page load (before the app is
// "ready"), so it must absorb the full cold-load latency and needs a longer
// wait than the global assertion default under parallel load.
async function expectLoginModal(page) {
  await expect(page.locator('#stac-browser-auth-modal')).toBeVisible({ timeout: 15000 });
}

test.describe('Global authConfig (legacy single scheme)', () => {
  test('apiKey in header: 401 shows login, retry succeeds with header', async ({ page, worker }) => {
    await configureBrowser(page, {
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    });
    const catalog = createStaticCatalog();
    await catalog.createServer(worker);
    await requireAuth(worker, ROOT_URL, hasHeader('x-api-key', 'secret'));

    await page.goto(catalog.root.getBrowserPath());

    // The 401 must trigger the login form
    await expectLoginModal(page);

    // The retried request must carry the API key header
    const retried = page.waitForRequest(req => req.url().startsWith(ROOT_URL) && Boolean(req.headers()['x-api-key']));
    await submitApiKey(page, 'secret');
    expect((await retried).headers()['x-api-key']).toBe('secret');

    await waitForBrowserReady(page);
    await expect(page.getByRole('heading', { name: /Example Catalog/ })).toBeVisible();
    // Logged in: the header button offers logout
    await expect(page.getByRole('button', { name: /log out/i })).toBeVisible();
  });

  test('logout clears the credentials', async ({ page, worker }) => {
    await configureBrowser(page, {
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    });
    const catalog = createStaticCatalog();
    await catalog.createServer(worker);
    await requireAuth(worker, ROOT_URL, hasHeader('x-api-key', 'secret'));

    await page.goto(catalog.root.getBrowserPath());
    await expectLoginModal(page);
    await submitApiKey(page, 'secret');
    await waitForBrowserReady(page);

    await page.getByRole('button', { name: /log out/i }).click();
    await expect(page.getByText(/logged out successfully/i)).toBeVisible();

    // Without the credentials the catalog asks for a login again
    await page.goto(catalog.root.getBrowserPath());
    await expectLoginModal(page);
  });

  async function openLoginDialog(page, worker) {
    await configureBrowser(page, {
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: 'Get a key from **the portal**.' },
    });
    const catalog = createStaticCatalog();
    await catalog.createServer(worker);
    await requireAuth(worker, ROOT_URL, hasHeader('x-api-key', 'secret'));
    await page.goto(catalog.root.getBrowserPath());
    await expectLoginModal(page);
    const dialog = page.getByRole('dialog', { name: 'Authentication' });
    return { dialog, field: dialog.locator('input[type="password"]') };
  }

  async function expectDismissed(page) {
    await expect(page.locator('#stac-browser-auth-modal')).not.toBeVisible();
    await expect(page.getByRole('heading', { name: /Example Catalog/ })).not.toBeVisible();
  }

  test('the login dialog shows the description of the method, has the focus in the field and closes on a click outside if nothing was entered', async ({ page, worker }) => {
    const { dialog, field } = await openLoginDialog(page, worker);
    await expect(dialog.locator('strong', { hasText: 'the portal' })).toBeVisible();
    await expect(field).toBeFocused();
    await page.mouse.click(5, 400);
    await expectDismissed(page);
  });

  test('the login dialog asks before discarding entered values on Escape or a click outside', async ({ page, worker }) => {
    const { dialog, field } = await openLoginDialog(page, worker);
    const confirm = page.getByRole('dialog', { name: 'Unsaved Changes' });
    await field.fill('typed');

    await page.mouse.click(5, 400);
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Stay' }).click();
    await expect(confirm).not.toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(field).toHaveValue('typed');

    await field.focus();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Leave', exact: true }).click();
    await expectDismissed(page);
  });
});

test.describe('Authenticated media', () => {
  const ITEM_URL = 'https://stac.example/item.json';
  const THUMB_URL = 'https://stac.example/thumb.png';

  function createCatalogWithItem() {
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.assets.thumbnail.href = THUMB_URL;
    return { catalog, item };
  }

  async function openThumbnailsTab(page) {
    const tab = page.getByRole('tab', { name: /thumbnails/i });
    await expect(tab).toBeVisible();
    await tab.click();
    return page.locator('.previews img.thumbnail').first();
  }

  test('thumbnails carry the private query parameter without object URLs', async ({ page, worker }) => {
    await configureBrowser(page, {
      authConfig: { type: 'apiKey', in: 'query', name: 'API_KEY' },
    });
    const { catalog, item } = createCatalogWithItem();
    await catalog.createServer(worker);
    await mockImage(worker, THUMB_URL, hasQuery('API_KEY', 'secret'));
    await requireAuth(worker, ROOT_URL, hasQuery('API_KEY', 'secret'));

    await page.goto(item.getBrowserPath());
    await expectLoginModal(page);
    await submitApiKey(page, 'secret');
    await waitForBrowserReady(page);

    const img = await openThumbnailsTab(page);
    await expect.poll(() => img.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    await expect(img).toHaveAttribute('src', /API_KEY=secret/);
  });

  test('failed thumbnails are hidden on cards, but kept in the thumbnails tab', async ({ page, worker }) => {
    const { catalog, item } = createCatalogWithItem();
    await catalog.createServer(worker);
    const requests = await mockImage(worker, THUMB_URL, () => false);

    await page.goto(catalog.root.getBrowserPath());
    await waitForBrowserReady(page);
    await expect.poll(() => requests.length).toBeGreaterThan(0);
    await expect(page.locator('.card img.thumbnail')).toHaveCount(0);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    const img = await openThumbnailsTab(page);
    // Keeps the image, which opens in the image viewer
    await expect(img).toHaveAttribute('src', THUMB_URL);
  });

  test('card thumbnails on the catalog page load with the auth header', async ({ page, worker }) => {
    await configureBrowser(page, {
      catalogUrl: ROOT_URL,
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    });
    const { catalog } = createCatalogWithItem();
    await catalog.createServer(worker);
    await mockImage(worker, THUMB_URL, hasHeader('x-api-key', 'secret'));
    await requireAuth(worker, ROOT_URL, hasHeader('x-api-key', 'secret'));

    await page.goto('/');
    await expectLoginModal(page);
    await submitApiKey(page, 'secret');
    await waitForBrowserReady(page);

    const img = page.locator('.card img.thumbnail').first();
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    await expect(img).toHaveAttribute('src', /^blob:/);
  });
});

test.describe('Authenticated map layers', () => {
  const ITEM_URL = 'https://stac.example/item.json';
  const DATA_URL = 'https://stac.example/data.tif';
  const PMTILES_URL = 'https://stac.example/tiles.pmtiles';
  const ZARR_URL = 'https://stac.example/store.zarr';

  // Record the requests the map makes for a URL (the data is not valid,
  // rendering is expected to fail after the request was made)
  async function recordRequests(worker, url) {
    const requests = [];
    await worker.use(
      http.get(url, ({ request }) => {
        requests.push({
          url: request.url,
          apiKey: request.headers.get('x-api-key'),
        });
        return new HttpResponse(null, { status: 404 });
      }),
    );
    return requests;
  }

  async function loginOnItemPage(page, worker, item, check) {
    await requireAuth(worker, ROOT_URL, check);
    await page.goto(item.getBrowserPath());
    await expectLoginModal(page);
    await submitApiKey(page, 'secret');
    await waitForBrowserReady(page);
  }

  const HEADER_AUTH = { authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' } };
  const QUERY_AUTH = { authConfig: { type: 'apiKey', in: 'query', name: 'API_KEY' } };

  test('GeoTIFF requests on the map carry the auth header', async ({ page, worker }) => {
    await configureBrowser(page, { ...HEADER_AUTH, displayGeoTiffByDefault: true });
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, DATA_URL);
    await loginOnItemPage(page, worker, item, hasHeader('x-api-key', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].apiKey).toBe('secret');
  });

  test('GeoTIFF requests on the map carry the private query parameter', async ({ page, worker }) => {
    await configureBrowser(page, { ...QUERY_AUTH, displayGeoTiffByDefault: true });
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, DATA_URL);
    await loginOnItemPage(page, worker, item, hasQuery('API_KEY', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].url).toContain('API_KEY=secret');
  });

  function addPmtilesLink(item) {
    item.data.links.push({
      rel: 'pmtiles',
      href: PMTILES_URL,
      type: 'application/vnd.pmtiles',
    });
  }

  test('PMTiles requests on the map carry the auth header', async ({ page, worker }) => {
    await configureBrowser(page, HEADER_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addPmtilesLink(item);
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, PMTILES_URL);
    await loginOnItemPage(page, worker, item, hasHeader('x-api-key', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].apiKey).toBe('secret');
  });

  test('PMTiles requests on the map carry the private query parameter', async ({ page, worker }) => {
    await configureBrowser(page, QUERY_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addPmtilesLink(item);
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, PMTILES_URL);
    await loginOnItemPage(page, worker, item, hasQuery('API_KEY', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].url).toContain('API_KEY=secret');
  });

  const TILEJSON_URL = 'https://stac.example/manifest.json';

  function addTileJsonLink(item) {
    item.data.links.push({
      rel: 'tilejson',
      href: TILEJSON_URL,
      type: 'application/json',
    });
  }

  test('TileJSON manifest requests on the map carry the auth header', async ({ page, worker }) => {
    await configureBrowser(page, HEADER_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addTileJsonLink(item);
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, TILEJSON_URL);
    await loginOnItemPage(page, worker, item, hasHeader('x-api-key', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].apiKey).toBe('secret');
  });

  test('TileJSON manifest requests on the map carry the private query parameter', async ({ page, worker }) => {
    await configureBrowser(page, QUERY_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addTileJsonLink(item);
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, TILEJSON_URL);
    await loginOnItemPage(page, worker, item, hasQuery('API_KEY', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].url).toContain('API_KEY=secret');
  });

  // Regression tests for #996: the placeholders must be filled, not percent-encoded
  const TILE_TEMPLATE = 'https://stac.example/tiles/{z}/{x}/{y}.png';
  const TILE_URL = /^https:\/\/stac\.example\/tiles\/\d+\/\d+\/\d+\.png\?API_KEY=secret$/;

  test('XYZ tile requests on the map carry the private query parameter', async ({ page, worker }) => {
    await configureBrowser(page, QUERY_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.links.push({ rel: 'xyz', href: TILE_TEMPLATE, type: 'image/png' });
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, 'https://stac.example/tiles/*');
    await loginOnItemPage(page, worker, item, hasQuery('API_KEY', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].url).toMatch(TILE_URL);
  });

  test('TileJSON tile requests on the map carry the private query parameter', async ({ page, worker }) => {
    await configureBrowser(page, QUERY_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addTileJsonLink(item);
    await catalog.createServer(worker);
    await worker.use(http.get(TILEJSON_URL, () => HttpResponse.json({ tilejson: '2.2.0', tiles: [TILE_TEMPLATE] })));
    const requests = await recordRequests(worker, 'https://stac.example/tiles/*');
    await loginOnItemPage(page, worker, item, hasQuery('API_KEY', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].url).toMatch(TILE_URL);
  });

  function addGeoZarrAsset(item) {
    item.data.assets.zarr = {
      href: ZARR_URL,
      type: 'application/vnd.zarr; version=3; profile=multiscales',
      title: 'Data Cube',
      roles: ['data'],
    };
  }

  test('GeoZarr requests on the map carry the auth header', async ({ page, worker }) => {
    await configureBrowser(page, HEADER_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addGeoZarrAsset(item);
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, `${ZARR_URL}/zarr.json`);
    await loginOnItemPage(page, worker, item, hasHeader('x-api-key', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].apiKey).toBe('secret');
  });

  test('GeoZarr requests on the map carry the private query parameter', async ({ page, worker }) => {
    await configureBrowser(page, QUERY_AUTH);
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    addGeoZarrAsset(item);
    await catalog.createServer(worker);
    const requests = await recordRequests(worker, `${ZARR_URL}/zarr.json`);
    await loginOnItemPage(page, worker, item, hasQuery('API_KEY', 'secret'));

    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0].url).toContain('API_KEY=secret');
  });
});

test.describe('Asset downloads', () => {
  const ITEM_URL = 'https://stac.example/item.json';

  async function openDownloadAfterLogin(page, worker, href, { allowedDomains = [], authRefs = false } = {}) {
    await configureBrowser(page, {
      catalogUrl: ROOT_URL,
      allowedDomains,
      authConfig: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    });
    const catalog = createStaticCatalog();
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.assets.data = {
      href,
      type: 'application/x-netcdf',
      title: 'NetCDF Data',
      roles: ['data'],
    };
    if (authRefs) {
      item.setMetadata({
        'auth:schemes': {
          apikey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        },
      });
      item.data.assets.data['auth:refs'] = ['apikey'];
    }
    await catalog.createServer(worker);
    await requireAuth(worker, ROOT_URL, hasHeader('x-api-key', 'secret'));

    await page.goto('/item.json');
    await expectLoginModal(page);
    await submitApiKey(page, 'secret');
    await waitForBrowserReady(page);

    await page.getByRole('button', { name: /netcdf data/i }).click();
    const download = page.getByRole('button', { name: /download/i }).first();
    await expect(download).toBeVisible();
    return download;
  }

  async function expectDownloadWithCredentials(worker, download, href) {
    await expect(download).not.toHaveAttribute('href');
    const requests = [];
    await worker.use(
      http.get(href, ({ request }) => {
        requests.push(Object.fromEntries(request.headers));
        return new HttpResponse('data', { headers: { 'Content-Type': 'application/x-netcdf' } });
      }),
    );
    await download.click();
    await expect.poll(() => requests.length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(requests[0]['x-api-key']).toBe('secret');
  }

  test('assets on the catalog host are downloaded with the header credentials', async ({ page, worker }) => {
    const href = 'https://stac.example/data.nc';
    const download = await openDownloadAfterLogin(page, worker, href);
    await expectDownloadWithCredentials(worker, download, href);
  });

  // Like CREODIAS: catalog on stac.creodias.eu, protected products on zipper.creodias.eu, allowedDomains ['creodias.eu']
  test('assets with auth:refs on an allowed domain are downloaded with the header credentials', async ({ page, worker }) => {
    const href = 'https://zipper.provider.example/products/1/data.nc';
    const download = await openDownloadAfterLogin(page, worker, href, { allowedDomains: ['provider.example'], authRefs: true });
    await expectDownloadWithCredentials(worker, download, href);
  });
});
