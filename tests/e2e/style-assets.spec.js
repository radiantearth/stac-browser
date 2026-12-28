/**
 * Mapbox/MapLibre style assets that are applied to the data they reference.
 */
import { http, HttpResponse, delay } from 'msw';
import { test, expect } from './fixtures.js';
import { waitForBrowserReady, waitForMapReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const ROOT_URL = 'https://stac.example/catalog.json';
const ITEM_URL = 'https://stac.example/item.json';
const STYLE_TYPE = 'application/vnd.mapbox.style+json';
// See MAX_SHOWN_ON_MAP in ShowAssetLinkMixin.js
const MAX_SHOWN_ON_MAP = 8;

// Style sources reference GeoJSON files relative to the style
function createStyle(color, files = ['vector']) {
  const sources = {};
  const layers = [];
  for (const file of files) {
    sources[file] = { type: 'geojson', data: `./${file}.geojson` };
    layers.push({ id: `${file}-fill`, type: 'fill', source: file, paint: { 'fill-color': color } });
  }
  return { version: 8, sources, layers };
}

function geojsonAsset(title) {
  const key = title.toLowerCase().replace(/\s+/g, '-');
  return { href: `https://stac.example/${key}.geojson`, type: 'application/geo+json', title, roles: ['data'] };
}

function styleAsset(key, title, roles = ['style']) {
  return { href: `https://stac.example/${key}.json`, type: STYLE_TYPE, title, roles };
}

const DEFAULT_ASSETS = {
  vector: geojsonAsset('Vector'),
  'style-default': styleAsset('default', 'Default style', ['style', 'default']),
  'style-alternative': styleAsset('alternative', 'Alternative style')
};

const DEFAULT_STYLES = {
  default: createStyle('#ff0000'),
  alternative: createStyle('#0000ff')
};

async function setup(page, worker, { assets = DEFAULT_ASSETS, styles = DEFAULT_STYLES, styleDelay = 0 } = {}) {
  const catalog = new StaticCatalog({ url: ROOT_URL });
  const item = catalog.addItem({ url: ITEM_URL });
  item.data.assets = assets;
  await catalog.createServer(worker);
  await worker.use(
    http.get(/\/[\w-]+\.geojson$/, () => HttpResponse.json(item.data.geometry)),
    ...Object.entries(styles).map(([key, style]) => http.get(new RegExp(`/${key}\\.json$`), async () => {
      await delay(styleDelay);
      return HttpResponse.json(style);
    }))
  );
  await page.goto(item.getBrowserPath());
  await waitForBrowserReady(page);
  await waitForMapReady(page);
}

function asset(page, title) {
  return page.locator('.asset', { hasText: title });
}

function shownBadge(page, title) {
  return asset(page, title).locator('.badge.shown');
}

async function openAsset(page, title) {
  const panel = asset(page, title);
  // The toggle's accessible name also contains the file format badges
  const toggle = panel.getByRole('button', { name: new RegExp(title) });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  // Wait for the buttons, otherwise a button that isn't rendered yet counts as hidden
  await expect(panel.locator('.href-actions')).toBeVisible();
  return panel;
}

async function clickAssetButton(page, title, name) {
  const panel = await openAsset(page, title);
  await panel.getByRole('button', { name }).click();
}

const DATA_TITLES = /^(Vector|Second|Third)/;

async function withLayerControl(page, callback) {
  await page.locator('.ol-layercontrol button').click();
  const control = page.locator('.layercontrol');
  try {
    // The list is rendered after opening, reading it right away returns nothing
    await expect(control.locator('.title').first()).toBeVisible();
    return await callback(control);
  }
  finally {
    await page.locator('.ol-layercontrol button').click();
  }
}

// Data layers in the layer switcher, the layer on top first
function expectLayers(page, titles, options = {}) {
  return withLayerControl(page, control => expect(control.locator('.title').filter({ hasText: DATA_TITLES })).toHaveText(titles, options));
}

function expectLayer(page, title, options = {}) {
  return withLayerControl(page, control => expect(control.locator('.title').filter({ hasText: title })).toBeVisible(options));
}

test.describe('Style assets', () => {
  test('the default style is applied and can\'t be hidden', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Vector', 'Show on map');
    await expect(shownBadge(page, 'Default style')).toBeVisible();
    await expectLayers(page, ['Vector, style: Default style']);

    const panel = await openAsset(page, 'Default style');
    await expect(panel.getByRole('button', { name: 'Hide from map' })).toBeHidden();
  });

  test('another style replaces the default style until it is hidden', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Vector', 'Show on map');
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Alternative style')).toBeVisible();
    await expect(shownBadge(page, 'Default style')).toBeHidden();
    await expectLayers(page, ['Vector, style: Alternative style']);

    // The data stays on the map with the default style
    await clickAssetButton(page, 'Alternative style', 'Hide from map');
    await expect(shownBadge(page, 'Vector')).toBeVisible();
    await expect(shownBadge(page, 'Default style')).toBeVisible();
    await expectLayers(page, ['Vector, style: Default style']);
  });

  test('showing a style shows its data, hiding the data hides the style', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Vector')).toBeVisible();
    await expectLayers(page, ['Vector, style: Alternative style']);

    await clickAssetButton(page, 'Vector', 'Hide from map');
    await expect(page.locator('.badge.shown')).toHaveCount(0);
  });

  test('showing a style again reveals the layer that was hidden in the layer switcher', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Vector')).toBeVisible();

    await withLayerControl(page, control => control.locator('li', { hasText: 'Vector' }).last().getByRole('checkbox').uncheck());
    await expect(shownBadge(page, 'Alternative style')).toBeHidden();

    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Alternative style')).toBeVisible();
    await expect(shownBadge(page, 'Vector')).toBeVisible();
  });

  test('data that only a style shows can be reordered', async ({ page, worker }) => {
    await setup(page, worker, { assets: { ...DEFAULT_ASSETS, second: geojsonAsset('Second') } });
    await clickAssetButton(page, 'Second', 'Show on map');
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    // The layer on top is listed first
    await expectLayers(page, ['Vector, style: Alternative style', 'Second']);

    await withLayerControl(page, control => control.locator('li', { hasText: 'Vector' }).last().getByRole('button', { name: 'Move down' }).click());
    await expectLayers(page, ['Second', 'Vector, style: Alternative style']);
  });

  test('moving data passes the next layer, not its own style', async ({ page, worker }) => {
    await setup(page, worker, { assets: { ...DEFAULT_ASSETS, second: geojsonAsset('Second') } });
    await clickAssetButton(page, 'Vector', 'Show on map');
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await clickAssetButton(page, 'Second', 'Show on map');
    await expect(shownBadge(page, 'Second')).toBeVisible();
    await expectLayers(page, ['Second', 'Vector, style: Alternative style']);

    await withLayerControl(page, control => control.locator('li', { hasText: 'Vector' }).last().getByRole('button', { name: 'Move up' }).click());
    await expectLayers(page, ['Vector, style: Alternative style', 'Second']);
  });

  test('a selected style that failed to load can be hidden', async ({ page, worker }) => {
    await setup(page, worker, { assets: { ...DEFAULT_ASSETS, 'style-broken': styleAsset('broken', 'Broken style') } });
    await worker.use(http.get(/\/broken\.json$/, () => new HttpResponse(null, { status: 404 })));
    await clickAssetButton(page, 'Broken style', 'Show on map');

    await clickAssetButton(page, 'Broken style', 'Hide from map');
    const panel = await openAsset(page, 'Broken style');
    await expect(panel.getByRole('button', { name: 'Show on map' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Hide from map' })).toBeHidden();
  });

  test('styles don\'t count against the layer limit', async ({ page, worker }) => {
    const assets = { ...DEFAULT_ASSETS };
    for (let i = 1; i < MAX_SHOWN_ON_MAP; i++) {
      assets[`data-${i}`] = geojsonAsset(`Data ${i}`);
    }
    await setup(page, worker, { assets });
    await clickAssetButton(page, 'Vector', 'Show on map');
    for (let i = 1; i < MAX_SHOWN_ON_MAP; i++) {
      // The assets must be added one after another
      // eslint-disable-next-line no-await-in-loop
      await clickAssetButton(page, `Data ${i}`, 'Show on map');
      // eslint-disable-next-line no-await-in-loop
      await expect(shownBadge(page, `Data ${i}`)).toBeVisible();
    }
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Alternative style')).toBeVisible();
    await expect(page.locator('.global-error')).toBeHidden();
  });

  test('hiding data keeps the other data of its style', async ({ page, worker }) => {
    await setup(page, worker, {
      assets: { ...DEFAULT_ASSETS, second: geojsonAsset('Second') },
      styles: { ...DEFAULT_STYLES, alternative: createStyle('#0000ff', ['vector', 'second']) }
    });
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Vector')).toBeVisible();
    await expect(shownBadge(page, 'Second')).toBeVisible();

    await clickAssetButton(page, 'Vector', 'Hide from map');
    await expect(shownBadge(page, 'Vector')).toBeHidden();
    await expect(shownBadge(page, 'Second')).toBeVisible();
  });

  test('hiding data keeps the other data of its style at the position of the style', async ({ page, worker }) => {
    await setup(page, worker, {
      assets: { ...DEFAULT_ASSETS, second: geojsonAsset('Second'), third: geojsonAsset('Third') },
      styles: { ...DEFAULT_STYLES, alternative: createStyle('#0000ff', ['vector', 'second']) }
    });
    await clickAssetButton(page, 'Vector', 'Show on map');
    await clickAssetButton(page, 'Third', 'Show on map');
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Second')).toBeVisible();
    await expectLayers(page, ['Second, style: Alternative style', 'Third', 'Vector, style: Alternative style']);

    await clickAssetButton(page, 'Vector', 'Hide from map');
    await expect(shownBadge(page, 'Vector')).toBeHidden();
    await expectLayers(page, [/^Second/, 'Third']);
  });

  test('a style that is the default for only some of its data can be hidden', async ({ page, worker }) => {
    // Vector: the default style applies, Second: only the alternative style references it, so it's its default
    await setup(page, worker, {
      assets: { ...DEFAULT_ASSETS, second: geojsonAsset('Second') },
      styles: { ...DEFAULT_STYLES, alternative: createStyle('#0000ff', ['vector', 'second']) }
    });
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(shownBadge(page, 'Vector')).toBeVisible();
    await expect(shownBadge(page, 'Second')).toBeVisible();
    await expectLayer(page, 'Vector, style: Alternative style');

    await clickAssetButton(page, 'Alternative style', 'Hide from map');
    await expect(shownBadge(page, 'Default style')).toBeVisible();
    await expect(shownBadge(page, 'Vector')).toBeVisible();
    await expectLayer(page, 'Vector, style: Default style');
  });

  test('a style that is still loading is kept when other data is shown', async ({ page, worker }) => {
    await setup(page, worker, { assets: { ...DEFAULT_ASSETS, second: geojsonAsset('Second') }, styleDelay: 1500 });
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await clickAssetButton(page, 'Second', 'Show on map');
    await expect(shownBadge(page, 'Alternative style')).toBeVisible({ timeout: 10000 });
    await expect(shownBadge(page, 'Second')).toBeVisible();
    await expectLayers(page, ['Second', 'Vector, style: Alternative style']);
  });
});
