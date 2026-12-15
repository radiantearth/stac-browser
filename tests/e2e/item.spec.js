/**
 * Item properties, geometry & assets tests.
 *
 * Exercises viewing an item in a STAC catalog.
 * Verifies metadata rendering, geometry display, asset listing, and breadcrumb navigation.
 */
import { test, expect } from './fixtures.js';
import { waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';
import API from '../fixtures/instances/api.js';
import { http, HttpResponse } from 'msw';

test.describe('Item view - Metadata', () => {
  function createCatalog() {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    
    const item = collection.addItem({ url: 'https://stac.example/item.json' })
      .setMetadata({ title: 'Test Item 2025-001', datetime: '2025-01-01T00:00:00Z' });
    return { catalog, collection, item };
  }

  function createAPI() {
    const api = API.minimalApi();
    const collection = api.addCollection('collection')
      .setMetadata({ title: "Example EO Collection", description: "An example STAC Collection with EO extension." });
    const items = api.addManyItems(collection, 3);
    return { api, collection, items };
  }

  test('Catalog - should display item metadata', async ({ page, worker }) => {
    const { catalog, collection, item } = createCatalog(); 
    await catalog.createServer(worker);
    
    await page.goto(catalog.root.getBrowserPath());
    await waitForBrowserReady(page);
    
    await page.getByRole('link', { name: new RegExp(collection.getMetadata().title, 'i') }).click();
    await waitForBrowserReady(page);
    
    const collectionTitle = await page.getByRole('heading', { name: new RegExp(collection.getMetadata().title, 'i') });
    await expect(collectionTitle).toBeVisible();
    
    await page.getByRole('link', { name: new RegExp(item.getMetadata().title, 'i') }).click();
    await waitForBrowserReady(page);
    
    const itemTitle = await page.getByRole('heading', { name: new RegExp(item.getMetadata().title, 'i') });
    await expect(itemTitle).toBeVisible();
  });

  test('should escape proj:wkt2 instead of rendering it as HTML', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    item.setMetadata({ 'proj:wkt2': 'PROJCRS["x</pre><img src=x onerror="window.__xss=true">"]' });
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    const wkt = page.locator('pre', { hasText: 'PROJCRS' });
    await expect(wkt).toBeVisible();
    await expect(wkt).toContainText('<img src=x onerror=');
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });

  test('should escape other formatted properties instead of rendering them as HTML', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    const payload = '<img src=x onerror="window.__xss=true">';
    item.setMetadata({
      'grid:code': `FOO-${payload}`,
      'processing:software': { [payload]: payload }
    });
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    await expect(page.getByText(`FOO-${payload}`)).toBeVisible();
    await expect(page.getByText(`${payload} (${payload})`)).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });

  test('should display rich item properties from EO collection', async ({ page, worker }) => {
    const { api, items } = createAPI();
    await api.createServer(worker);
    
    const item = items[0];
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    // check heading shows item id
    await expect(page.getByRole('heading', { name: new RegExp(item.data.id, 'i') })).toBeVisible();
    
    await expect(page.getByText(/cloud cover/i)).toBeVisible();
    await expect(page.getByText(/constellation/i)).toBeVisible();
    await expect(page.getByText(/time of data begins/i)).toBeVisible();
    
    //expand and view metadata, JSON from other servers opens in the viewer instead of being downloaded
    await page.getByRole('button', { name: /metadata/i }).click();
    await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
    
    //expand and view measurements
    await page.getByRole('button', { name: /measurements/i }).click();
    // bands are listed
    await expect(page.locator('.row:has-text("Bands")').getByText(/B1/i)).toBeVisible();
    await expect(page.locator('.row:has-text("Bands")').getByText(/B2/i)).toBeVisible();
    await expect(page.locator('.row:has-text("Bands")').getByText(/B3/i)).toBeVisible();
  });

  test('API - should display item metadata', async ({ page, worker }) => {
    const { api, items } = createAPI();
    await api.createServer(worker);
    
    const item = items[0];
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    // check heading shows item id
    await expect(page.getByRole('heading', { name: new RegExp(item.data.id, 'i') })).toBeVisible();
    
    await expect(page.getByText(/cloud cover/i)).toBeVisible();
    await expect(page.getByText(/constellation/i)).toBeVisible();
    await expect(page.getByText(/time of data begins/i)).toBeVisible();
    
    //expand and view metadata, JSON from other servers opens in the viewer instead of being downloaded
    await page.getByRole('button', { name: /metadata/i }).click();
    await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
    
    //expand and view measurements
    await page.getByRole('button', { name: /measurements/i }).click();
    // bands are listed
    await expect(page.locator('.row:has-text("Bands")').getByText(/B1/i)).toBeVisible();
    await expect(page.locator('.row:has-text("Bands")').getByText(/B2/i)).toBeVisible();
    await expect(page.locator('.row:has-text("Bands")').getByText(/B3/i)).toBeVisible();
  });

  test('map & thumbnails behave correctly', async ({ page, worker }) => {
    const { api, items } = createAPI();
    await api.createServer(worker);
    const item = items[0];
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.maps-preview')).toBeVisible();
    const thumbTab = page.getByRole('tab', { name: /thumbnails/i });
    await thumbTab.click();
    await expect(page.getByRole('tabpanel', { name: /thumbnails/i })).toBeVisible();
    const mapTab = page.getByRole('tab', { name: /map/i });
    await mapTab.click();
    const zoomIn = page.locator('.maps-preview button', { hasText: '+' }).first();
    const zoomOut = page.locator('.maps-preview button').filter({ hasText: /[-\u2013\u2212]/ }).first();
    const fullscreen = page.locator('.maps-preview button', { hasText: /\u26F6|fullscreen/i }).first();
    await expect(zoomIn).toBeEnabled();
    await expect(zoomOut).toHaveCount(1);
    await expect(fullscreen).toBeEnabled();
  });

  test('additional resources links are shown', async ({ page, worker }) => {
    const { api, items } = createAPI();
    await api.createServer(worker);
    const item = items[0];
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    // The item has "via" and "describedby" links which appear under
    // "Additional Resources" (or similar heading) on the item view.
    await expect(page.getByRole('heading', { name: /additional resources/i })).toBeVisible();
  });
});

test.describe('Item view - Assets', () => {
  function createCatalog() {
    const catalog = new StaticCatalog({url: 'https://stac.example/catalog.json'});
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    const item = collection.addItem({ url: 'https://stac.example/item.json' });
    return { catalog, collection, item };
  }

  function createAPI() {
    const api = API.minimalApi();
    const collection = api.addCollection('collection', {})
      .setMetadata({ title: "Example EO Collection", description: "An example STAC Collection with EO extension." });
    const items = api.addManyItems(collection, 3);
    const item = items[0];
    return { api, collection, item };
  }

  // Catalog tests
  test('Catalog - should list item assets', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    await catalog.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.assets')).toBeVisible();
  });
  
  test('Catalog - renders asset with title and href', async ({ page, worker }) => {    
    const { catalog, item } = createCatalog();
    await catalog.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    // target the data-asset for this test
    const asset = item.data.assets.data;
    
    const assetBtn = page.getByRole('button', { name: new RegExp(asset.title, 'i') }).first();
    
    await expect(assetBtn).toBeVisible();
    await assetBtn.click();
    await waitForBrowserReady(page);
    
    // the expanded asset panel shows Download / Copy URL / Show on map buttons
    await expect(page.getByRole('button', { name: /download/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /show on map/i })).toBeVisible();
  });

  // API tests
  test('API - should list item assets', async ({ page, worker }) => {
    const { api, item } = createAPI();
    await api.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.assets')).toBeVisible();
  });
  
  test('API - renders asset with title and href', async ({ page, worker }) => {    
    const { api, item } = createAPI();
    await api.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    // ignore the first asset which is a thumbnail.
    const assetKey = Object.keys(item.data.assets)[1];
    const asset = item.data.assets[assetKey];
    
    const assetBtn = page.getByRole('button', { name: new RegExp(asset.title, 'i') }).first();
    
    await expect(assetBtn).toBeVisible();
    await assetBtn.click();
    await waitForBrowserReady(page);
    
    // the expanded asset panel shows Download / Copy URL / Show on map buttons
    await expect(page.getByRole('button', { name: /download/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /show on map/i })).toBeVisible();
  });
});

test.describe('Item view - Authentication and storage schemes', () => {
  test('assets list their schemes with the details in popovers', async ({ page, worker }) => {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const item = catalog.addItem({ url: 'https://stac.example/item.json' });
    item.setMetadata({
      'auth:schemes': {
        partner: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: 'Ask the provider for a key.' },
        sso: { type: 'openIdConnect', openIdConnectUrl: 'https://auth.example/.well-known/openid-configuration', title: 'Example SSO' },
      },
      'storage:schemes': { store: { type: 'custom-s3', title: 'Example Storage', platform: 'https://storage.example', region: 'eu-1' } },
    });
    item.data.assets.data['auth:refs'] = ['partner', 'sso'];
    item.data.assets.data['storage:refs'] = ['store'];
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    // The schemes are not shown in the metadata of the item
    await expect(page.locator('.metadata-card.ext-auth, .metadata-card.ext-storage')).toHaveCount(0);
    await page.getByRole('button', { name: /measurements/i }).click();

    const list = page.locator('.asset-schemes').filter({ visible: true });
    // Schemes without a title are named by type and key
    await expect(list.getByRole('button')).toHaveText(['API key - partner', 'Example SSO', 'Example Storage']);
    // The schemes are not shown in the metadata of the asset either
    await expect(page.locator('.asset-alternative .metadata-card.ext-storage')).toHaveCount(0);

    await list.getByRole('button', { name: 'API key - partner' }).click();
    const authPopover = page.locator('.popover').filter({ hasText: 'Ask the provider for a key.' });
    await expect(authPopover).toBeVisible();
    await expect(authPopover).toContainText('HTTP header');
    await expect(authPopover).toContainText('X-API-Key');
    await page.keyboard.press('Escape');
    await expect(authPopover).toBeHidden();

    // Schemes with a title show their type in the popover
    await list.getByRole('button', { name: 'Example SSO' }).click();
    const ssoPopover = page.locator('.popover').filter({ hasText: 'auth.example' });
    await expect(ssoPopover).toBeVisible();
    await expect(ssoPopover).toContainText('OpenID Connect');

    await list.getByRole('button', { name: 'Example Storage' }).click();
    const storagePopover = page.locator('.popover').filter({ hasText: 'eu-1' });
    await expect(storagePopover).toBeVisible();
    await expect(storagePopover).toContainText('storage.example');
  });
});

test.describe('Item view - Alternate thumbnails', () => {
  // A minimal 1x1 PNG, served for the HTTPS alternate of an S3-only thumbnail.
  const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const THUMB_URL = 'https://stac.example/thumbnail-https.png';

  function createCatalog() {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    catalog.addCollection({ url: 'https://stac.example/collection.json' });
    const item = catalog.addItem({ url: 'https://stac.example/item.json' });
    // The thumbnail's main access mechanism is S3 (which a browser can't display),
    // but it provides an HTTPS alternate that a browser *can* display. STAC Browser
    // should fall back to the alternate. See
    // https://github.com/radiantearth/stac-browser/issues/910
    item.data.assets = {
      thumbnail: {
        href: 's3://example-bucket/thumbnail.png',
        type: 'image/png',
        roles: ['thumbnail'],
        title: 'Thumbnail Image',
        'alternate:name': 'S3',
        alternate: {
          https: {
            href: THUMB_URL,
            type: 'image/png',
            'alternate:name': 'HTTPS'
          }
        }
      }
    };
    item.addToExtensions('https://stac-extensions.github.io/alternate-assets/v1.2.0/schema.json');
    return { catalog, item };
  }

  test('falls back to the HTTPS alternate and actually renders the image', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    await catalog.createServer(worker);
    // Serve an actual image for the HTTPS alternate (added after createServer,
    // which resets handlers).
    await worker.use(
      http.get(THUMB_URL, () => {
        const bytes = Uint8Array.from(atob(PNG_BASE64), c => c.charCodeAt(0));
        return new HttpResponse(bytes, { headers: { 'Content-Type': 'image/png' } });
      })
    );

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    // Open the thumbnails tab.
    const thumbTab = page.getByRole('tab', { name: /thumbnails/i });
    await thumbTab.click();
    await expect(page.getByRole('tabpanel', { name: /thumbnails/i })).toBeVisible();

    // The rendered thumbnail must use the HTTPS alternate URL, not the S3 href.
    const img = page.locator('img.thumbnail');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', THUMB_URL);

    // And the image must have actually loaded (decoded to a non-zero size).
    await expect
      .poll(() => img.evaluate(el => el.complete && el.naturalWidth > 0))
      .toBe(true);
  });
});

test.describe('Item view - Asset actions', () => {
  test('files are only offered for download if they are downloaded, SVG files of the same origin are never opened', async ({ page, worker, baseURL }) => {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const item = catalog.addItem({ url: 'https://stac.example/item.json' });
    item.data.assets = {
      local: { href: `${baseURL}/legend.svg`, type: 'image/svg+xml', roles: ['metadata'], title: 'Local legend' },
      legend: { href: 'https://stac.example/legend.svg', type: 'image/svg+xml', roles: ['metadata'], title: 'Legend' },
      report: { href: 'https://stac.example/report.pdf', type: 'application/pdf', roles: ['metadata'], title: 'Report' },
      chart: { href: 'https://stac.example/chart.png', type: 'image/png', roles: ['metadata'], title: 'Chart' }
    };
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    const expandAsset = async (title) => {
      const asset = page.locator('.asset').filter({ has: page.locator('.accordion-button .title', { hasText: new RegExp(`^${title}$`) }) });
      await asset.locator('.accordion-button').click();
      return asset.locator('.actions');
    };
    const download = { name: /download/i };
    const open = { name: /open in new tab/i };

    // SVG files opened from the origin of STAC Browser could run scripts with access to its storage
    const local = await expandAsset('Local legend');
    await expect(local.getByRole('button', download)).toHaveAttribute('download');
    await expect(local.getByRole('button', open)).toHaveCount(0);

    // Browsers ignore the download attribute for files of other origins and show them instead,
    // SVG files of other origins can be opened
    const legend = await expandAsset('Legend');
    await expect(legend.getByRole('button', download)).toHaveCount(0);
    await legend.getByRole('button', { name: 'Show image' }).click();
    const footer = page.getByRole('dialog').locator('.modal-footer');
    await expect(footer.getByRole('button', open)).toBeVisible();
    await expect(footer.getByRole('button', download)).toHaveCount(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const report = await expandAsset('Report');
    await expect(report.getByRole('button', open)).toBeVisible();
    await expect(report.getByRole('button', download)).toHaveCount(0);

    // Files with a viewer get its button instead, the viewer offers to open them
    const chart = await expandAsset('Chart');
    await expect(chart.getByRole('button', { name: 'Show image' })).toBeVisible();
    await expect(chart.getByRole('button', open)).toHaveCount(0);
  });

  test('Show on map scrolls the map into view below the sticky header', async ({ page, worker }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const item = catalog.addItem({ url: 'https://stac.example/item.json' });
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    const title = item.data.assets.data.title;
    const asset = page.locator('.asset', { hasText: title });
    await asset.getByRole('button', { name: title }).click();
    const showOnMap = asset.getByRole('button', { name: /show on map/i });
    await expect(showOnMap).toBeVisible();

    // Scroll the button to the bottom of the viewport, which moves the top of the map behind the sticky header.
    // Relative to the button, so that it doesn't depend on the height of the header (fonts differ by OS).
    const map = page.locator('.maps-preview');
    const isBelowStickyHeader = () => map.evaluate(el => {
      const header = document.querySelector('#stac-browser > header').getBoundingClientRect();
      return el.getBoundingClientRect().top >= header.bottom;
    });
    await showOnMap.evaluate(el => {
      window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().bottom - window.innerHeight + 10, behavior: 'instant' });
    });
    await expect(showOnMap).toBeInViewport({ ratio: 1 });
    expect(await isBelowStickyHeader()).toBe(false);

    await showOnMap.click();
    await expect.poll(isBelowStickyHeader).toBe(true);
  });
});

test.describe('Item view - Geometry', () => {
  function createCatalog() {
    const catalog = new StaticCatalog({url: 'https://stac.example/catalog.json'});
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    const item = collection.addItem({ url: 'https://stac.example/item.json' });
    return { catalog, collection, item };
  }

  function createAPI() {
    const api = API.minimalApi();
    const collection = api.addCollection('collection', {});
    const items = api.addManyItems(collection, 3);
    const item = items[0];
    return { api, collection, item };
  }

  // Catalog tests
  test('Catalog - renders a map with item geometry', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    await catalog.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.map')).toBeVisible();
  });
  
  test('Catalog - map & thumbnails behave correctly', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    await catalog.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.maps-preview')).toBeVisible();
    
    const thumbTab = page.getByRole('tab', { name: /thumbnails/i });
    await thumbTab.click();
    await waitForBrowserReady(page);
    
    await expect(page.getByRole('tabpanel', { name: /thumbnails/i })).toBeVisible();
    
    const mapTab = page.getByRole('tab', { name: /map/i });
    await mapTab.click();
    await waitForBrowserReady(page);
    
    const zoomIn = page.locator('.maps-preview button', { hasText: '+' }).first();
    const zoomOut = page.locator('.maps-preview button').filter({ hasText: /[-\u2013\u2212]/ }).first();
    const fullscreen = page.locator('.maps-preview button', { hasText: /\u26F6|fullscreen/i }).first();
    await expect(zoomIn).toBeEnabled();
    await expect(zoomOut).toHaveCount(1);
    await expect(fullscreen).toBeEnabled();
  });

  // API tests
  test('API - renders a map with item geometry', async ({ page, worker }) => {
    const { api, item } = createAPI();
    await api.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.map')).toBeVisible();
  });
  
  test('API - map & thumbnails behave correctly', async ({ page, worker }) => {
    const { api, item } = createAPI();
    await api.createServer(worker);
    
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.maps-preview')).toBeVisible();
    
    const thumbTab = page.getByRole('tab', { name: /thumbnails/i });
    await thumbTab.click();
    await waitForBrowserReady(page);
    
    await expect(page.getByRole('tabpanel', { name: /thumbnails/i })).toBeVisible();
    
    const mapTab = page.getByRole('tab', { name: /map/i });
    await mapTab.click();
    await waitForBrowserReady(page);
    
    const zoomIn = page.locator('.maps-preview button', { hasText: '+' }).first();
    const zoomOut = page.locator('.maps-preview button').filter({ hasText: /[-\u2013\u2212]/ }).first();
    const fullscreen = page.locator('.maps-preview button', { hasText: /\u26F6|fullscreen/i }).first();
    await expect(zoomIn).toBeEnabled();
    await expect(zoomOut).toHaveCount(1);
    await expect(fullscreen).toBeEnabled();
  });
});

test.describe('Item view - Histograms', () => {
  // count doesn't match the number of buckets, the buckets define the chart
  const HISTOGRAM = { count: 4, min: 0, max: 3, buckets: [5, 10, 2] };

  function createCatalog() {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const item = catalog.addItem({ url: 'https://stac.example/item.json' });
    return { catalog, item };
  }

  test('renders the histogram of migrated raster:bands as chart', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    item.data.assets = {
      data: {
        href: 'https://stac.example/data.tif',
        type: 'image/tiff; application=geotiff',
        title: 'Raster Data',
        roles: ['data'],
        'raster:bands': [{ data_type: 'uint8', histogram: HISTOGRAM }]
      }
    };
    item.addToExtensions('https://stac-extensions.github.io/raster/v1.1.0/schema.json');
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    await page.getByRole('button', { name: /Raster Data/i }).first().click();

    await expect(page.locator('.metadata-table .histogram canvas')).toBeVisible();
  });

  test('renders raster:histogram in the item properties as chart', async ({ page, worker }) => {
    const { catalog, item } = createCatalog();
    item.setMetadata({ 'raster:histogram': HISTOGRAM });
    item.addToExtensions('https://stac-extensions.github.io/raster/v2.0.0/schema.json');
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    await expect(page.locator('.histogram canvas')).toBeVisible();
  });
});
