/**
 * Collection metadata & assets tests.
 *
 * Verifies rendering a STAC collection: metadata fields, spatial extent map,
 * item listing, and detail controls.
 */
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import { clearClipboard, configureBrowser, readClipboard, waitForBrowserReady } from './helpers.js';
import { commitToStore } from '../helpers/store.js';
import StaticCatalog from '../fixtures/instances/static.js';
import API from '../fixtures/instances/api.js';
import Queryables from '../fixtures/builders/queryables.js';

test.describe('Collection Metadata', () => {
  function createStaticCatalog() {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    return { catalog, collection };
  }

  function createAPI() {
    const api = API.minimalApi();
    const collection = api.addCollection('collection')
      .setMetadata({ title: "Example EO Collection", description: "An example STAC Collection with EO extension." });
    api.addManyItems(collection, 3);
    return { api, collection };
  }

  test('Catalog - should load and display collection metadata', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    const title = "Example EO Collection";
    const description = "An example STAC Collection with EO extension.";
    
    collection.setMetadata({ title, description });
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    // Collection metadata should be displayed
    await expect(page.getByRole('heading', { name: new RegExp(title, 'i') })).toBeVisible();
    await expect(page.getByText(new RegExp(description, 'i'))).toBeVisible();
    
    // Keywords from the collection should be visible
    await Promise.all(collection.getMetadata().keywords.map((kw) => {
      const badge = page.locator('.keywords .keyword', { hasText: new RegExp(kw, 'i') });
      return expect(badge.first()).toBeVisible();
    }));
    
    // License should be visible
    await expect(page.getByRole('link', { name: new RegExp(collection.getMetadata().license, 'i') })).toBeVisible();
    
    // Temporal extent should be visible with start date
    const start = collection.getMetadata().extent.temporal.interval[0][0].split('T')[0];
    await expect(page.getByText(new RegExp(start))).toBeVisible();
  });

  test('API - sortables and queryables links are not listed as additional resources', async ({ page, worker }) => {
    const { api, collection } = createAPI();
    collection.addLink({ rel: 'http://www.opengis.net/def/rel/ogc/1.0/sortables', href: `${collection.getAbsoluteUrl()}/sortables`, type: 'application/schema+json' });
    collection.addLink({ rel: 'http://www.opengis.net/def/rel/ogc/1.0/queryables', href: `${collection.getAbsoluteUrl()}/queryables`, type: 'application/schema+json' });
    collection.addLink({ rel: 'describedby', href: 'https://stac.example/docs.html', type: 'text/html', title: 'Documentation' });
    await api.createServer(worker);

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);

    await expect(page.getByRole('link', { name: /Documentation/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /sortables/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /queryables/i })).toHaveCount(0);
  });

  // Regression test for https://github.com/radiantearth/stac-browser/issues/954
  // An open-ended temporal extent ("{0} until present") dropped its start date in
  // non-English languages because interpolation values were passed to vue-i18n as
  // options instead of values, resolving {0} to an empty string.
  test('Catalog - open-ended temporal extent keeps its start date in non-English languages', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    await catalog.createServer(worker);

    await page.goto(`${collection.getBrowserPath()}?.language=de`);
    await waitForBrowserReady(page);

    // Default collection fixture has an open-ended interval, e.g. ["2020-01-01T00:00:00Z", null].
    const year = collection.getMetadata().extent.temporal.interval[0][0].slice(0, 4);
    const temporalValue = page.locator('section.metadata .row', { hasText: 'Zeitliche Ausdehnung' }).locator('.value');
    // The start date must be present alongside the German "until present" marker,
    // not just "bis jetzt" on its own.
    await expect(temporalValue).toContainText(year);
    await expect(temporalValue).toContainText('bis jetzt');
  });

  test.describe('Temporal extents', () => {
    test.use({ timezoneId: 'America/New_York' });

    test('Catalog - optionally omits midnight from temporal extents', async ({ page, worker }) => {
      const { catalog, collection } = createStaticCatalog();
      await configureBrowser(page, { omitTimeForMidnight: true });
      await catalog.createServer(worker);

      await page.goto(collection.getBrowserPath());
      await waitForBrowserReady(page);

      const temporalValue = page.locator('section.metadata .row', { hasText: /temporal extent/i }).locator('.value');
      await expect(temporalValue).toHaveText('2020-01-01 until present');
    });

    test('Catalog - keeps midnight time by default', async ({ page, worker }) => {
      const { catalog, collection } = createStaticCatalog();
      await catalog.createServer(worker);

      await page.goto(collection.getBrowserPath());
      await waitForBrowserReady(page);

      const temporalValue = page.locator('section.metadata .row', { hasText: /temporal extent/i }).locator('.value');
      await expect(temporalValue).toHaveText('2020-01-01 0:00:00 UTC until present');
    });

    test('Catalog - keeps meaningful times when midnight omission is enabled', async ({ page, worker }) => {
      const { catalog, collection } = createStaticCatalog();
      collection.setMetadata({
        extent: {
          spatial: collection.getMetadata().extent.spatial,
          temporal: { interval: [['2020-01-01T12:34:56Z', null]] }
        }
      });
      await configureBrowser(page, { omitTimeForMidnight: true });
      await catalog.createServer(worker);

      await page.goto(collection.getBrowserPath());
      await waitForBrowserReady(page);

      const temporalValue = page.locator('section.metadata .row', { hasText: /temporal extent/i }).locator('.value');
      await expect(temporalValue).toHaveText('2020-01-01 12:34:56 UTC until present');
    });

    test('Catalog card - optionally omits midnight from temporal extents', async ({ page, worker }) => {
      const { catalog } = createStaticCatalog();
      await configureBrowser(page, { omitTimeForMidnight: true });
      await catalog.createServer(worker);

      await page.goto(catalog.root.getBrowserPath());
      await waitForBrowserReady(page);

      const temporalValue = page.locator('.catalog-card .datetime');
      await expect(temporalValue).toHaveText('2020-01-01 until present');
    });

    test('Catalog card - keeps midnight time by default', async ({ page, worker }) => {
      const { catalog } = createStaticCatalog();
      await catalog.createServer(worker);

      await page.goto(catalog.root.getBrowserPath());
      await waitForBrowserReady(page);

      await expect(page.locator('.catalog-card .datetime')).toHaveText('2020-01-01 0:00:00 UTC until present');
    });

    test('Catalog card - keeps meaningful times when midnight omission is enabled', async ({ page, worker }) => {
      const { catalog, collection } = createStaticCatalog();
      collection.setMetadata({
        extent: {
          spatial: collection.getMetadata().extent.spatial,
          temporal: { interval: [['2020-01-01T12:34:56Z', null]] }
        }
      });
      await configureBrowser(page, { omitTimeForMidnight: true });
      await catalog.createServer(worker);

      await page.goto(catalog.root.getBrowserPath());
      await waitForBrowserReady(page);

      await expect(page.locator('.catalog-card .datetime')).toHaveText('2020-01-01 12:34:56 UTC until present');
    });

    for (const isCard of [false, true]) {
      const name = isCard ? 'Catalog card' : 'Catalog';
      const selector = isCard ? '.catalog-card .datetime' : 'section.metadata .row:has-text("Temporal extent") .value';

      test(`${name} - keeps both midnight dates in a closed interval`, async ({ page, worker }) => {
        const { catalog, collection } = createStaticCatalog();
        collection.setMetadata({
          extent: {
            spatial: collection.getMetadata().extent.spatial,
            temporal: { interval: [['2020-01-01T00:00:00Z', '2020-12-31T00:00:00Z']] }
          }
        });
        await configureBrowser(page, { omitTimeForMidnight: true });
        await catalog.createServer(worker);

        await page.goto((isCard ? catalog.root : collection).getBrowserPath());
        await waitForBrowserReady(page);

        await expect(page.locator(selector)).toHaveText('2020-01-01–12-31');
      });

      test(`${name} - keeps times when a later interval is not midnight`, async ({ page, worker }) => {
        const { catalog, collection } = createStaticCatalog();
        collection.setMetadata({
          extent: {
            spatial: collection.getMetadata().extent.spatial,
            temporal: {
              interval: [
                ['2020-01-01T00:00:00Z', null],
                ['2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'],
                ['2020-06-01T12:34:56Z', null]
              ]
            }
          }
        });
        await configureBrowser(page, { omitTimeForMidnight: true });
        await catalog.createServer(worker);

        await page.goto((isCard ? catalog.root : collection).getBrowserPath());
        await waitForBrowserReady(page);

        if (isCard) {
          await expect(page.locator(selector)).toHaveText('2020-01-01 0:00:00 UTC until present');
        }
        else {
          await expect(page.locator(selector).locator('li')).toHaveText([
            '2020-01-01 00:00:00 UTC–2020-01-02 00:00:00 UTC',
            '2020-06-01 12:34:56 UTC until present'
          ]);
        }
      });
    }
  });

  test('API - should load and display collection metadata', async ({ page, worker }) => {
    const { api, collection } = createAPI();
    
    await api.createServer(worker);
    
    await page.goto(api.root.getBrowserPath());
    await waitForBrowserReady(page);
    
    const title = collection.getMetadata().title;
    const description = collection.getMetadata().description;

    await page.getByRole('link', { name: new RegExp(title, 'i') }).click();
    await waitForBrowserReady(page);
    
    // Collection metadata should be displayed
    await expect(page.getByRole('heading', { name: new RegExp(title, 'i') })).toBeVisible();
    await expect(page.getByText(new RegExp(description, 'i'))).toBeVisible();
    
    // Keywords from the collection should be visible
    await Promise.all(collection.getMetadata().keywords.map((kw) => {
      const badge = page.locator('.keywords .keyword', { hasText: new RegExp(kw, 'i') });
      return expect(badge.first()).toBeVisible();
    }));
    
    // License should be visible
    await expect(page.getByRole('link', { name: new RegExp(collection.getMetadata().license, 'i') })).toBeVisible();
    
    // Temporal extent should be visible with start date (in span tag, not item datetime tags)
    const start = collection.getMetadata().extent.temporal.interval[0][0].split('T')[0];
    await expect(page.locator('span', { hasText: new RegExp(start) }).first()).toBeVisible();  
    
    // map/thumbnail tabs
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
    
    // metadata, assets, providers sections should render
    await expect(page.locator('section.metadata.mb-4').first()).toBeVisible();
    await expect(page.locator('.providers')).toBeVisible();
    await expect(page.locator('.assets').first()).toBeVisible();
  });

  // Regression test for https://github.com/radiantearth/stac-browser/issues/1074
  test('Catalog - item asset definitions show their key', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    collection.setMetadata({
      item_assets: {
        model: { title: 'Model', roles: ['model'] }
      }
    });
    await catalog.createServer(worker);

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);

    const definition = page.locator('.assets', { has: page.getByRole('heading', { name: 'Asset in Items' }) }).locator('.asset').first();
    await definition.getByRole('button', { name: /Model/ }).click();
    await expect(definition.locator('.asset-alternative')).toContainText('Items provide this asset with the key model.');
    await expect(definition.locator('.asset-alternative code')).toHaveText('model');
  });

  test('Catalog - alternates of item asset definitions show the key of the main asset', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    collection.setMetadata({
      item_assets: {
        model: {
          title: 'Model',
          roles: ['model'],
          alternate: {
            s3: { 'alternate:name': 'S3' }
          }
        }
      }
    });
    await catalog.createServer(worker);

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);

    const definition = page.locator('.assets', { has: page.getByRole('heading', { name: 'Asset in Items' }) }).locator('.asset').first();
    await definition.getByRole('button', { name: /Model/ }).click();
    await definition.getByRole('tab', { name: 'S3' }).click();
    const alternative = definition.locator('.tab-pane.active .asset-alternative');
    await expect(alternative).toContainText('Items provide this asset with the key model.');
    await expect(alternative.locator('code')).toHaveText('model');
  });
});

test.describe('Collection - toolBar', () => {
  function createStaticCatalog() {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    return { catalog, collection };
  }
  
  test('should have a working source view button, show STAC Version', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    const sourceButton = page.getByRole('button', { name: /source/i });
    await expect(sourceButton).toBeVisible();
    await sourceButton.click();
    
    // Confirm the source popover shows the STAC version label and value
    await expect(page.getByText(/STAC Version/i)).toBeVisible();
    await expect(page.getByText(/1\.1\.0/)).toBeVisible();
  });
  
  test('source view closes on outside click', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    const sourceButton = page.getByRole('button', { name: /source/i });
    await expect(sourceButton).toBeVisible();
    await sourceButton.click();
    
    await expect(page.getByText(/STAC Version/i)).toBeVisible();
    // Click outside the popover to close it
    await page.locator('body').click({ position: { x: 0, y: 0 } });
    await expect(page.getByText(/STAC Version/i)).not.toBeVisible();
  });
  
  test('share button is visible', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    const shareButton = page.locator('#popover-share-btn');
    await expect(shareButton).toBeVisible();
  });
  
  test('share button copies collection\'s URL to clipboard', async ({ page, worker, context }) => {
    const { catalog, collection } = createStaticCatalog();
    await context.grantPermissions(['clipboard-write', 'clipboard-read']);
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    const shareButton = page.locator('#popover-share-btn');
    await expect(shareButton).toBeVisible();
    await shareButton.click();
    
    // The share popover contains a copy button; click it to copy the current page URL
    const copyButton = page.getByRole('button', { name: /copy/i });
    await expect(copyButton).toBeVisible();
    await clearClipboard(page);
    await copyButton.click();
    
    // The URL copied to clipboard should match the collection's URL
    await expect.poll(() => readClipboard(page)).not.toEqual('');
    const clipboardText = await readClipboard(page);
    expect(clipboardText).toBe(page.url());
  });
  
  test('should have a working back to catalog button', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    const upButton = page.getByRole('button', { name: /up/i });
    await expect(upButton).toBeVisible();
    await upButton.click();
    
    // Should navigate back to the catalog page
    await expect(page.getByRole('heading', { name: /example catalog/i })).toBeVisible();
  });
});

test.describe('Collection - Items', () => {
  function createStaticCatalog() {
    const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
    const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
    return { catalog, collection };
  }

  function createAPI() {
    const api = API.minimalApi();
    const collection = api.addCollection('collection')
      .setMetadata({ title: "Example EO Collection", description: "An example STAC Collection with EO extension." });
    api.addManyItems(collection, 3);
    return { api, collection };
  }
  
  // Catalog tests
  test('Catalog - renders a single child item as a link', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    const item = collection.addItem({ url: 'https://stac.example/item.json' }).setMetadata({ title: 'Example Item' });
    
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    // The child item should be rendered as a link with the item ID
    const itemLink = page.getByRole('link', { name: new RegExp(item.getMetadata().title, 'i')  });
    await expect(itemLink).toBeVisible();
  });
  
  test('Catalog - renders multiple child items', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    const item1 = collection.addItem({ url: 'https://stac.example/item1.json' }).setMetadata({ title: 'Example Item 1' });
    const item2 = collection.addItem({ url: 'https://stac.example/item2.json' }).setMetadata({ title: 'Example Item 2' });
    
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.items .card-grid > *')).toHaveCount(2);
    
    await expect(page.getByRole('link', { name: new RegExp(item1.getMetadata().title, 'i') })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(item2.getMetadata().title, 'i') })).toBeVisible();
  });
  
  test('Catalog - renders no items message when collection has no item links', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    await expect(page.locator('.items .card-grid > *')).toHaveCount(0);
    
    // A message indicating no items should be visible
    await expect(page.getByText(/No items available for this collection./i)).toBeVisible();
  });
  
  test('Catalog - navigates into an item on click → URL matches item.getBrowserPath()', async ({ page, worker }) => {
    const { catalog, collection } = createStaticCatalog();
    const item = collection.addItem({ url: 'https://stac.example/item.json' }).setMetadata({ title: 'Example Item' });
    
    await catalog.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    const itemLink = page.getByRole('link', { name: new RegExp(item.getMetadata().title, 'i') });
    await expect(itemLink).toBeVisible();
    await itemLink.click();
    
    // Should navigate to the item's getBrowserPath()
    await expect(page.getByRole('heading', { name: new RegExp(item.getMetadata().title, 'i') })).toBeVisible();
  });

  // API tests
  test('API - items are visible from collection listing page', async ({ page, worker }) => {
    const { api, collection } = createAPI();
    await api.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    // items from "item" links should be visible
    const itemLinks = page.getByRole('link', { name: /example-item-/i });
    await expect(itemLinks.first()).toBeVisible();
  });

  test('API - items navigation from collection to item view', async ({ page, worker }) => {
    const { api, collection } = createAPI();
    await api.createServer(worker);
    
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    
    // click the first item link to navigate to item view
    const itemLink = page.getByRole('link', { name: /example-item-0/i }).first();
    await expect(itemLink).toBeVisible();
    await itemLink.click();
    await waitForBrowserReady(page);
    
    // item heading should show the item id
    await expect(page.getByRole('heading', { name: /example-item-0/i })).toBeVisible();
  });

  // The heading of the item list must end up fully below the sticky header, not hidden behind it
  const isBelowStickyHeader = locator => locator.evaluate(el => {
    const header = document.querySelector('#stac-browser > header');
    return el.getBoundingClientRect().top >= header.getBoundingClientRect().bottom;
  });

  test('API - bottom pagination scrolls the item list into view below the sticky header', async ({ page, worker }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    const api = API.minimalApi({}, { defaultLimit: 12 });
    const collection = api.addCollection('collection').setMetadata({ title: 'Paginated Collection' });
    api.addManyItems(collection, 30);
    await api.createServer(worker);

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);

    const next = page.getByRole('button', { name: /^Next/ });
    await expect(next).toHaveCount(2);
    await next.last().click();
    await expect(page.getByRole('link', { name: 'example-item-12' }).first()).toBeVisible();

    await expect.poll(() => isBelowStickyHeader(page.locator('.items > header'))).toBe(true);
  });

  test('API - bottom pagination scrolls an item list heading that is hidden behind the sticky header', async ({ page, worker }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const api = API.minimalApi({}, { defaultLimit: 12, prevLinkEnabled: true });
    const collection = api.addCollection('collection').setMetadata({ title: 'Paginated Collection' });
    api.addManyItems(collection, 14);
    await api.createServer(worker);

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    await page.getByRole('button', { name: /^Next/ }).first().click();
    await expect(page.getByRole('link', { name: 'example-item-13' }).first()).toBeVisible();

    // On the short last page the whole list fits on the screen,
    // so its heading can be within the viewport but behind the header
    const previous = page.getByRole('button', { name: /Previous/ });
    await expect(previous).toHaveCount(2);
    const listHeader = page.locator('.items > header');
    await listHeader.evaluate(el => window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 2, behavior: 'instant' }));
    expect(await isBelowStickyHeader(listHeader)).toBe(false);
    await expect(previous.last()).toBeInViewport({ ratio: 1 });

    await previous.last().click();
    await expect(page.getByRole('link', { name: 'example-item-0' }).first()).toBeVisible();
    await expect.poll(() => isBelowStickyHeader(listHeader)).toBe(true);
  });
});

test.describe('STAC Collection item search', () => {
  const selectSortField = async (page, text) => {
    const sortSelect = page.locator('.sort .multiselect');
    await sortSelect.locator('.multiselect__select').click();
    const sortInput = sortSelect.locator('input.multiselect__input');
    await sortInput.fill(text);
    await sortInput.press('Enter');
  };

  function createAPIWithSearch() {
    const api = API.minimalApi(
      { url: "https://stac.example/api/" },
      {
        defaultLimit: 5,
        prevLinkEnabled: true,
        firstLinkEnabled: true,
        lastLinkEnabled: true
      }
    );
    const collection = api.addCollection('collection1')
      .setMetadata({ title: 'Test Collection' });
    api.addManyItems(collection, 10);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
    return { api, collection };
  }
    
  test('Collection view should show item search options', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
    await expect(page.getByRole('heading', { name: collection.getMetadata().title })).toBeVisible();
      
    // show filter button should be visible and open the search form
    const showFilterButton = page.getByRole('button', { name: /show filters/i });
    await expect(showFilterButton).toBeVisible();
    await showFilterButton.click();
      
    await expect(await page.getByLabel(/items per page/i)).toBeVisible();
    await expect(await page.getByLabel(/spatial extent/i)).toBeVisible();
    await expect(await page.getByPlaceholder(/select date range/i)).toBeVisible();
  });

  test('date range can be typed into the date filter', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
    await page.getByRole('button', { name: /show filters/i }).click();

    const input = page.getByPlaceholder(/select date range/i);
    await input.fill('2021-03-04 10:20:30 - 2021-03-05 11:22:33');
    await input.press('Enter');
    const request = page.waitForRequest(r => r.url().includes('/collections/collection1/items'));
    await page.getByRole('button', { name: /submit/i }).click();
    const url = new URL((await request).url());
    expect(url.searchParams.get('datetime')).toBe('2021-03-04T10:20:30.000Z/2021-03-05T11:22:33.999Z');
  });
    
  test('a failed filter request shows the error description of the API', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
    await page.getByRole('button', { name: /show filters/i }).click();

    await worker.use(http.get('https://stac.example/api/collections/collection1/items', () => {
      return HttpResponse.json({ code: 'InvalidFilter', description: 'The filter is not valid' }, { status: 400 });
    }));
    await page.getByRole('button', { name: /submit/i }).click();
    const alert = page.locator('.global-error');
    await expect(alert).toContainText('The filter is not valid');
    await expect(alert).not.toContainText('status code 400');
  });

  test('the items show a loading indicator while they are filtered', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
    await page.getByRole('button', { name: /show filters/i }).click();

    // Delays the response, which is then served by the API
    await worker.use(http.get('https://stac.example/api/collections/collection1/items', async () => {
      await new Promise(resolve => {
        setTimeout(resolve, 1500);
      });
    }));
    await page.getByRole('button', { name: /submit/i }).click();
    const loading = page.locator('.items .loading');
    await expect(loading).toBeVisible();
    await expect(loading).toBeHidden();
  });

  test('configured default sort is not reported as unapplied filter change', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/ogcapi-features#sort');
    await api.createServer(worker);
    await page.goto(api.root.getBrowserPath());
    await commitToStore(page, 'config', { defaultItemSort: '-properties.datetime' });
    // Navigate within the app so that the configured default sort is kept
    await page.evaluate((path) => {
      document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$router.push(path);
    }, collection.getBrowserPath());
    await expect(page.getByRole('heading', { name: collection.getMetadata().title })).toBeVisible();

    await page.getByRole('button', { name: /show filters/i }).click();
    const sortSelect = page.locator('.sort .multiselect');
    const unapplied = page.getByTitle(/changes have not been applied/i);
    await expect(sortSelect.locator('.multiselect__single')).toHaveText('Default (Time of Data, Descending)');
    await expect(unapplied).toHaveCount(0);

    // Selecting the field of the default sort keeps its direction and doesn't change the results
    await selectSortField(page, 'Time of Data');
    await expect(sortSelect.locator('.multiselect__single')).toHaveText('Time of Data');
    await expect(page.locator('.sort').getByTitle(/descending order/i)).toHaveAttribute('aria-pressed', 'true');
    await expect(unapplied).toHaveCount(0);

    // Changing the sort direction is an unapplied change
    await page.locator('.sort').getByTitle(/ascending order/i).click();
    await expect(unapplied).toBeVisible();
  });

  test('sortables without title get translated labels that follow language switches', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/ogcapi-features#sort');
    // Serve the sortables through the generic JSON Schema endpoint builder
    const sortables = new Queryables(api);
    sortables.url = `collections/${collection.id}/sortables`;
    sortables.data.properties = {
      'properties.datetime': { type: 'string' },
      'properties.eo:cloud_cover': { type: 'number' }
    };
    api.endpoints.push(sortables);
    collection.addLink({
      rel: 'http://www.opengis.net/def/rel/ogc/1.0/sortables',
      href: sortables.getAbsoluteUrl(),
      type: 'application/schema+json'
    });
    await api.createServer(worker);
    await page.goto(api.root.getBrowserPath());
    await commitToStore(page, 'config', { defaultItemSort: '-properties.datetime' });
    await page.evaluate((path) => {
      document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$router.push(path);
    }, collection.getBrowserPath());
    await expect(page.getByRole('heading', { name: collection.getMetadata().title })).toBeVisible();

    await page.getByRole('button', { name: /show filters/i }).click();
    const sortSelect = page.locator('.sort .multiselect');
    await sortSelect.locator('.multiselect__select').click();
    await expect(sortSelect.locator('.multiselect__option')).toContainText(['Default (Time of Data, Descending)', 'Cloud Cover', 'Time of Data']);
    await sortSelect.locator('input.multiselect__input').press('Escape');
    await selectSortField(page, 'Cloud Cover');
    await expect(sortSelect.locator('.multiselect__single')).toHaveText('Cloud Cover');

    await page.evaluate(() => {
      document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$store.dispatch('switchLocale', { locale: 'de' });
    });
    // Both the selected option and the list of options are translated
    await expect(sortSelect.locator('.multiselect__single')).toHaveText('Wolkenbedeckung');
    await sortSelect.locator('.multiselect__select').click();
    await expect(sortSelect.locator('.multiselect__option')).toContainText(['Standardeinstellung (Zeitstempel der Daten, Absteigend)', 'Wolkenbedeckung', 'Zeitstempel der Daten']);
  });

  test('changing limit should result in the according number of items rendered', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
      
    // open filters and set limit to 5
    const showFilterButton = page.getByRole('button', { name: /show filters/i });
    await showFilterButton.click();
    const limitInput = page.getByLabel(/items per page/i);
    await limitInput.fill('5');
      
    // submit search and verify 5 items are rendered
    const submitButton = page.getByRole('button', { name: /submit/i });
    await submitButton.click();
    const itemCards = page.locator('.item-card');
    await expect(itemCards).toHaveCount(5);
  });
    
  test('item search can be paginated with Next and Previous buttons', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
      
    // open filters and submit search with default limit of 5
    const showFilterButton = page.getByRole('button', { name: /show filters/i });
    await showFilterButton.click();
    const submitButton = page.getByRole('button', { name: /submit/i });
    await submitButton.click();
      
    const itemCards = page.locator('.item-card');
    const nextButton = page.getByRole('button', { name: /next/i }).first();
    const prevButton = page.getByRole('button', { name: /previous/i }).first();
      
    // verify first page shows 5 items, Next enabled, Previous disabled
    await expect(itemCards).toHaveCount(5);
    await expect(nextButton).toBeEnabled();
    await expect(prevButton).toBeDisabled();
      
    // click Next and verify second page shows 5 items, Next disabled, Previous enabled
    await nextButton.click();
    await expect(itemCards).toHaveCount(5);
    await expect(nextButton).toBeDisabled();
    await expect(prevButton).toBeEnabled();
      
    // click Previous and verify first page is shown again with 5 items, Next enabled, Previous disabled
    await prevButton.click();
    await expect(itemCards).toHaveCount(5);
    await expect(nextButton).toBeEnabled();
    await expect(prevButton).toBeDisabled(); 
  });
    
  test('item search can be paginated with First and Last buttons', async ({ page, worker }) => {
    const { api, collection } = createAPIWithSearch();
    await api.createServer(worker);
    await page.goto(collection.getBrowserPath());
      
    // open filters and submit search with default limit of 5
    const showFilterButton = page.getByRole('button', { name: /show filters/i });
    await showFilterButton.click();
    const submitButton = page.getByRole('button', { name: /submit/i });
    await submitButton.click();
      
    const itemCards = page.locator('.item-card');
    const firstButton = page.getByRole('button', { name: /first/i }).first();
    const lastButton = page.getByRole('button', { name: /last/i }).first();
    const nextButton = page.getByRole('button', { name: /next/i }).first();
    const prevButton = page.getByRole('button', { name: /previous/i }).first();
      
    // verify first page shows 5 items, First disabled, Last enabled
    await expect(itemCards).toHaveCount(5);
    await expect(firstButton).toBeDisabled();
    await expect(lastButton).toBeEnabled();
      
    // click Last to jump to the last page and verify it shows 5 items, Next disabled, First enabled
    await lastButton.click();
    await expect(itemCards).toHaveCount(5);
    await expect(nextButton).toBeDisabled();
    await expect(firstButton).toBeEnabled();
      
    // click First and verify first page is shown again
    await firstButton.click();
    await expect(itemCards).toHaveCount(5);
    await expect(prevButton).toBeDisabled();
  });

  // The extent starts late in the UTC day, which is already the next day east of UTC.
  for (const timezoneId of ['UTC', 'Europe/Zurich', 'America/Los_Angeles']) {
    test.describe(`in time zone ${timezoneId}`, () => {
      test.use({ timezoneId });

      test('date filter allows the first and last day of the temporal extent', async ({ page, worker }) => {
        const { api, collection } = createAPIWithSearch();
        collection.setMetadata({
          extent: {
            spatial: collection.getMetadata().extent.spatial,
            temporal: { interval: [['2005-07-01T23:59:59Z', '2005-07-31T00:00:01Z']] }
          }
        });
        await api.createServer(worker);
        await page.goto(collection.getBrowserPath());
        await page.getByRole('button', { name: /show filters/i }).click();

        const input = page.getByPlaceholder(/select date range/i);
        const day = (date) => page.locator(`[data-test-id="dp-${date}"]`).first();

        await test.step('Calendar enables the first and last day of the extent only', async () => {
          await input.click();
          await expect(day('2005-07-01')).toBeEnabled();
          await expect(day('2005-07-31')).toBeEnabled();
          await expect(day('2005-06-30')).toBeDisabled();
          await expect(day('2005-08-01')).toBeDisabled();
          await page.keyboard.press('Escape');
        });

        await test.step('A typed range is sent as UTC', async () => {
          await input.fill('2005-07-01 00:00:00 - 2005-07-01 23:59:59');
          await input.press('Enter');
          const request = page.waitForRequest(r => r.url().includes('/collections/collection1/items'));
          await page.getByRole('button', { name: /submit/i }).click();
          const url = new URL((await request).url());
          expect(url.searchParams.get('datetime')).toBe('2005-07-01T00:00:00.000Z/2005-07-01T23:59:59.999Z');
        });

        await test.step('The first day can be clicked, although the extent starts late that day', async () => {
          await input.click();
          await day('2005-07-01').click();
          await day('2005-07-01').click();
          await expect(input).toHaveValue(/^2005-07-01 .+ - 2005-07-01 /);
        });
      });
    });
  }
});
