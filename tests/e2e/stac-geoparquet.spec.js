/**
 * stac-geoparquet: files are shown and searched through the emulated STAC API (option stacGeoParquet).
 */
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { configureBrowser, waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { COLLECTION_ID, COLLECTIONS_FILE_URL, createCollectionsParquet, createStacGeoParquet, FILE_URL, ITEM_COUNT, parquetHandlers } from '../fixtures/stac-geoparquet.js';

const FILE_PATH = '/external/stac.example/data/items.parquet';
const API = `${FILE_URL}/~`;

// Sends a request through the store, like STAC Browser does for any API
function request(page, url) {
  return page.evaluate(async (target) => {
    const store = document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$store;
    try {
      const response = await store.dispatch('request', target);
      return { status: response.status, data: response.data };
    } catch (error) {
      return { status: error.response?.status, data: error.response?.data };
    }
  }, url);
}

async function openFile(page, worker) {
  await configureBrowser(page, { stacGeoParquet: true });
  await worker.use(...parquetHandlers());
  await page.goto(FILE_PATH);
  await expect(page).toHaveURL(/items\.parquet\/~\/$/);
  await waitForBrowserReady(page);
}

test.describe('stac-geoparquet', () => {

  test('a parquet file is redirected to the emulated API and lists its collection', async ({ page, worker }) => {
    await openFile(page, worker);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('items');
    await expect(page.getByText(`stac-geoparquet file with ${ITEM_COUNT} Items`)).toBeVisible();
    await expect(page.getByRole('link', { name: COLLECTION_ID }).first()).toBeVisible();
  });

  test('the header shows details about the file instead of the API', async ({ page, worker }) => {
    await openFile(page, worker);
    const button = page.locator('#popover-root-btn');
    await expect(button).toHaveText('GeoParquet');
    await button.click();
    const popover = page.locator('#popover-root');
    // The file, not the virtual URL of the emulated API
    await expect(popover.getByRole('textbox')).toHaveValue(FILE_URL);
    await expect(popover).toContainText(String(ITEM_COUNT));
    await expect(popover).toContainText('eo:cloud_cover');
  });

  test('the collection lists its items and the item page shows the full item', async ({ page, worker }) => {
    await openFile(page, worker);
    await page.goto(`${FILE_PATH}/~/collections/${COLLECTION_ID}`);
    await waitForBrowserReady(page);
    await expect(page.getByRole('heading', { name: COLLECTION_ID, level: 1 })).toBeVisible();
    await expect(page.locator('.items')).toContainText(String(ITEM_COUNT));
    await page.getByRole('link', { name: 'item-0', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'item-0', level: 1 })).toBeVisible();
    await expect(page.locator('.assets')).toContainText('data');
    await expect(page.getByRole('link', { name: 'Original STAC Item' })).toHaveAttribute('href', '/external/stac.example/items/item-0.json');
  });

  test('item search: paging, filters, sorting and errors', async ({ page, worker }) => {
    await openFile(page, worker);

    const page1 = await request(page, `${API}/collections/${COLLECTION_ID}/items?limit=12`);
    expect(page1.status).toBe(200);
    expect(page1.data.numberMatched).toBe(ITEM_COUNT);
    expect(page1.data.features.map(f => f.id).slice(0, 2)).toEqual(['item-0', 'item-1']);
    const next = page1.data.links.find(l => l.rel === 'next');
    const page2 = await request(page, next.href);
    expect(page2.data.features[0].id).toBe('item-12');

    const ids = async (query) => (await request(page, `${API}/search?limit=100&${query}`)).data.features.map(f => f.id);
    // The search box crosses the antimeridian, like item-0
    expect(await ids('bbox=170,-10,-170,10')).toEqual(['item-0']);
    // Only touches the geometry of item-1 near its corner
    expect(await ids('bbox=-139.5,0.5,-139,2')).toEqual(['item-1']);
    expect(await ids('bbox=-131,2,-129,3')).toEqual([]);
    expect(await ids('datetime=2024-01-03T00:00:00Z/2024-01-04T23:59:59Z')).toEqual(['item-2', 'item-3']);
    expect(await ids(`filter=${encodeURIComponent('"eo:cloud_cover" < 3')}`)).toEqual(['item-0', 'item-1', 'item-2']);
    expect(await ids(`filter=${encodeURIComponent("platform = 'odd' AND \"eo:cloud_cover\" BETWEEN 20 AND 24")}`)).toEqual(['item-21', 'item-23']);
    expect(await ids('ids=item-5,item-7')).toEqual(['item-5', 'item-7']);
    expect((await ids('sortby=-datetime')).slice(0, 2)).toEqual(['item-29', 'item-28']);
    // Arrays are compared as sets
    expect(await ids(`filter=${encodeURIComponent("A_EQUALS(('a', 'b'), ('b', 'a'))")}`)).toHaveLength(ITEM_COUNT);

    const invalid = await request(page, `${API}/search?filter=${encodeURIComponent('unknown = 1')}`);
    expect(invalid.status).toBe(400);
    const missing = await request(page, `${API}/collections/${COLLECTION_ID}/items/nope`);
    expect(missing.status).toBe(404);

    // Identical requests at the same time continue the same search
    const same = `${API}/search?limit=2&datetime=2024-01-05T00:00:00Z/2024-01-30T00:00:00Z`;
    const results = await Promise.all([request(page, same), request(page, same)]);
    expect(results.map(r => r.data.features.map(f => f.id))).toEqual([['item-4', 'item-5'], ['item-4', 'item-5']]);

    const queryables = await request(page, `${API}/queryables`);
    expect(queryables.data.properties['eo:cloud_cover']).toEqual({ type: 'number', minimum: 0, maximum: ITEM_COUNT - 1 });
    expect(queryables.data.properties.datetime).toEqual({ type: 'string', format: 'date-time' });
  });

  test('collections with a collection-mirror asset show their items', async ({ page, worker }) => {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    // The rows say that the items belong to another Collection
    collection.data.id = 'static-mirror';
    collection.data.assets.items = { href: FILE_URL, type: 'application/vnd.apache.parquet', roles: ['collection-mirror'] };
    await catalog.createServer(worker);
    await worker.use(...parquetHandlers());
    await configureBrowser(page, { stacGeoParquet: true });

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    await expect(page.getByRole('link', { name: 'item-0', exact: true }).first()).toBeVisible();
    await expect(page.locator('.items')).toContainText(String(ITEM_COUNT));

    // The items can be filtered like those of the emulated API
    await page.getByRole('button', { name: /show filters/i }).click();
    await expect(page.getByLabel(/spatial extent/i)).toBeVisible();
    await expect(page.getByPlaceholder(/select date range/i)).toBeVisible();
    await expect(page.locator('.sort .multiselect')).toBeVisible();

    const items = await request(page, 'https://stac.example/collection.json/~/collections/static-mirror/items?limit=1');
    expect(items.data.features[0].collection).toBe('static-mirror');
    const self = items.data.features[0].links.find(l => l.rel === 'self').href;
    expect(self).toBe('https://stac.example/collection.json/~/collections/static-mirror/items/item-0');
    expect((await request(page, self)).status).toBe(200);

    // The asset links to its items
    await page.getByRole('button', { name: /^items collection-mirror/ }).click();
    await page.getByRole('button', { name: 'Browse items' }).click();
    await expect(page).toHaveURL(/\/external\/stac\.example\/data\/items\.parquet\/~\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('items');
  });

  test('files with collections list them, with collection search and links to their items', async ({ page, worker }) => {
    await configureBrowser(page, { stacGeoParquet: true });
    await worker.use(...parquetHandlers(), ...parquetHandlers(COLLECTIONS_FILE_URL, createCollectionsParquet()));
    await page.goto('/external/stac.example/data/collections.parquet');
    await expect(page).toHaveURL(/collections\.parquet\/~\/$/);
    await waitForBrowserReady(page);
    await expect(page.getByRole('link', { name: 'Items in stac-geoparquet' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Another collection' }).first()).toBeVisible();

    const collectionsApi = `${COLLECTIONS_FILE_URL}/~`;
    const ids = async (query) => (await request(page, `${collectionsApi}/collections?${query}`)).data.collections.map(c => c.id);
    expect(await ids('q=north')).toEqual(['other']);
    expect(await ids('bbox=12,52,13,53')).toEqual(['other']);
    expect(await ids('datetime=2024-01-05T00:00:00Z/2024-01-06T00:00:00Z')).toEqual([COLLECTION_ID]);
    const landing = await request(page, `${collectionsApi}/`);
    expect(landing.data.links.filter(l => l.rel === 'child').map(l => l.href)).toEqual(['https://stac.example/catalog.json']);

    await page.getByRole('link', { name: 'Items in stac-geoparquet' }).first().click();
    await expect(page.getByRole('heading', { name: 'Items in stac-geoparquet', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'item-0', exact: true }).first()).toBeVisible();

    // The items are served below the Collection of the file with Collections
    const items = await request(page, `${collectionsApi}/collections/${COLLECTION_ID}/items?limit=1`);
    expect(items.status).toBe(200);
    expect(items.data.features[0].links.find(l => l.rel === 'collection').href).toBe(`${collectionsApi}/collections/${COLLECTION_ID}`);
  });

  test('files that the server compresses for the transfer are read completely', async ({ page, worker }) => {
    await configureBrowser(page, { stacGeoParquet: true });
    await worker.use(...parquetHandlers(FILE_URL, createStacGeoParquet(), { compressed: true }));
    await page.goto(FILE_PATH);
    await waitForBrowserReady(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('items');
    await expect(page.getByRole('link', { name: COLLECTION_ID }).first()).toBeVisible();
  });

  test('configured query parameters are sent with the file requests, not to the emulated API', async ({ page, worker }) => {
    const tokens = [];
    page.on('request', req => {
      if (req.url().startsWith(FILE_URL)) {
        tokens.push(new URL(req.url()).searchParams.get('token'));
      }
    });
    await configureBrowser(page, { stacGeoParquet: true, requestQueryParameters: { token: 'secret' } });
    await worker.use(...parquetHandlers());
    await page.goto('/');
    await waitForBrowserReady(page);
    const res = await request(page, `${API}/collections/${COLLECTION_ID}/items?limit=2`);
    expect(res.status).toBe(200);
    expect(res.data.features.map(f => f.id)).toEqual(['item-0', 'item-1']);
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.every(t => t === 'secret')).toBe(true);
  });

  test('authentication errors of the source are kept, so that users can log in', async ({ page, worker }) => {
    const url = 'https://stac.example/data/private.parquet';
    await configureBrowser(page, { stacGeoParquet: true });
    await worker.use(
      http.head(url, () => new HttpResponse(null, { status: 401, headers: { 'Access-Control-Allow-Origin': '*' } })),
      http.get(url, () => new HttpResponse(null, { status: 401, headers: { 'Access-Control-Allow-Origin': '*' } }))
    );
    await page.goto('/');
    await waitForBrowserReady(page);
    const res = await request(page, `${url}/~/`);
    expect(res.status).toBe(401);
  });

  test('row groups are skipped by datetime, also without start and end columns', async ({ page, worker }) => {
    await page.addInitScript(() => localStorage.setItem('stacGeoParquetTrace', '1'));
    await openFile(page, worker);
    const res = await request(page, `${API}/search?datetime=2024-01-02T00:00:00Z/2024-01-03T00:00:00Z&limit=100`);
    expect(res.data.features.map(f => f.id)).toEqual(['item-1', 'item-2']);
    const trace = await page.evaluate(() => window.__stacGeoParquetTraces.filter(t => t.url.includes('/search?')).pop());
    expect(trace.counters.rowGroupsPruned).toBe(2);
  });

  test('parquet URLs with a query string are not redirected', async ({ page, worker }) => {
    await configureBrowser(page, { stacGeoParquet: true });
    await worker.use(...parquetHandlers());
    await page.goto(`${FILE_PATH}?download=1`);
    await waitForBrowserReady(page);
    await expect(page).not.toHaveURL(/\/~\//);
  });

  test('without the option, parquet files are not handled', async ({ page, worker }) => {
    await worker.use(...parquetHandlers());
    await page.goto(FILE_PATH);
    await waitForBrowserReady(page);
    await expect(page).not.toHaveURL(/\/~\//);
  });

});
