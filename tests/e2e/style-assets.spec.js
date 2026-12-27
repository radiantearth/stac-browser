/**
 * Mapbox/MapLibre style assets that are applied to the data they reference.
 */
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { waitForBrowserReady, waitForMapReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

const ROOT_URL = 'https://stac.example/catalog.json';
const ITEM_URL = 'https://stac.example/item.json';
const STYLE_TYPE = 'application/vnd.mapbox.style+json';

function createStyle(color) {
  return {
    version: 8,
    // Relative to the style
    sources: { data: { type: 'geojson', data: './vector.geojson' } },
    layers: [{ id: 'fill', type: 'fill', source: 'data', paint: { 'fill-color': color } }]
  };
}

async function setup(page, worker) {
  const catalog = new StaticCatalog({ url: ROOT_URL });
  const item = catalog.addItem({ url: ITEM_URL });
  item.data.assets = {
    vector: { href: 'https://stac.example/vector.geojson', type: 'application/geo+json', title: 'Vector', roles: ['data'] },
    'style-default': { href: 'https://stac.example/default.json', type: STYLE_TYPE, title: 'Default style', roles: ['style', 'default'] },
    'style-alternative': { href: 'https://stac.example/alternative.json', type: STYLE_TYPE, title: 'Alternative style', roles: ['style'] }
  };
  await catalog.createServer(worker);
  await worker.use(
    http.get(/vector\.geojson$/, () => HttpResponse.json(item.data.geometry)),
    http.get(/default\.json$/, () => HttpResponse.json(createStyle('#ff0000'))),
    http.get(/alternative\.json$/, () => HttpResponse.json(createStyle('#0000ff')))
  );
  await page.goto(item.getBrowserPath());
  await waitForBrowserReady(page);
  await waitForMapReady(page);
}

function asset(page, title) {
  return page.locator('.asset', { hasText: title });
}

async function openAsset(page, title) {
  const panel = asset(page, title);
  // The toggle's accessible name also contains the file format badges
  const toggle = panel.getByRole('button', { name: new RegExp(title) });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  return panel;
}

async function clickAssetButton(page, title, name) {
  const panel = await openAsset(page, title);
  await panel.getByRole('button', { name }).click();
}

async function getLayerTitles(page) {
  await page.locator('.ol-layercontrol button').click();
  const titles = await page.locator('.layercontrol .title').filter({ hasText: /^Vector/ }).allTextContents();
  await page.locator('.ol-layercontrol button').click();
  return titles;
}

test.describe('Style assets', () => {
  test('the default style is applied and can\'t be hidden', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Vector', 'Show on map');
    await expect(asset(page, 'Default style').locator('.badge.shown')).toBeVisible();
    await expect.poll(() => getLayerTitles(page)).toEqual(['Vector, style: Default style']);

    const panel = await openAsset(page, 'Default style');
    // Wait for the buttons, otherwise a button that isn't rendered yet counts as hidden
    await expect(panel.locator('.href-actions')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Hide from map' })).toBeHidden();
  });

  test('another style replaces the default style until it is hidden', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Vector', 'Show on map');
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(asset(page, 'Alternative style').locator('.badge.shown')).toBeVisible();
    await expect(asset(page, 'Default style').locator('.badge.shown')).toBeHidden();
    await expect.poll(() => getLayerTitles(page)).toEqual(['Vector, style: Alternative style']);

    // The data stays on the map with the default style
    await clickAssetButton(page, 'Alternative style', 'Hide from map');
    await expect(asset(page, 'Vector').locator('.badge.shown')).toBeVisible();
    await expect(asset(page, 'Default style').locator('.badge.shown')).toBeVisible();
    await expect.poll(() => getLayerTitles(page)).toEqual(['Vector, style: Default style']);
  });

  test('showing a style shows its data, hiding the data hides the style', async ({ page, worker }) => {
    await setup(page, worker);
    await clickAssetButton(page, 'Alternative style', 'Show on map');
    await expect(asset(page, 'Vector').locator('.badge.shown')).toBeVisible();
    await expect.poll(() => getLayerTitles(page)).toEqual(['Vector, style: Alternative style']);

    await clickAssetButton(page, 'Vector', 'Hide from map');
    await expect(page.locator('.badge.shown')).toHaveCount(0);
  });
});
