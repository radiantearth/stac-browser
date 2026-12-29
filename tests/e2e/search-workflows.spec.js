/**
 * End-to-end user workflows for the search filter carry-over.
 *
 * Each test drives a complete user flow through the UI and verifies the visible
 * behavior and the requests. The store logic is covered by tests/unit/search-store.test.js.
 *
 * - CQL filters composed in the collection search are rebuilt with their real
 *   operator classes when carried into a collection that supports them.
 * - The carry-over is non-destructive: a filter dropped at one collection is
 *   available again at another collection that supports it, and the collection
 *   search form keeps its state when switching tabs back and forth.
 * - Plain browsing is unaffected by filters from an unrelated item search.
 * - Once the user executes their own item search, navigating on does not
 *   re-import the collection search criteria.
 * - URL-provided free-text terms seed the search form.
 * - Resetting a search clears its bucket and stops the carry-over.
 */
import { test, expect } from './fixtures.js';
import API from '../fixtures/instances/api.js';
import { waitForBrowserReady } from './helpers.js';

const addFreeTextTerm = async (page, term) => {
  const freeTextGroup = page.locator('.filter-freetext').first();
  const multiselect = freeTextGroup.locator('.multiselect');
  await multiselect.locator('.multiselect__tags').click();
  const input = multiselect.locator('input.multiselect__input');
  await expect(input).toBeVisible();
  await input.fill(term);
  await input.press('Enter');
  await expect(freeTextGroup.locator('.multiselect__tag').filter({ hasText: term })).toBeVisible();
};

const addItemIdTerm = async (page, term) => {
  const group = page.locator('.filter-item-id').first();
  const multiselect = group.locator('.multiselect');
  await multiselect.locator('.multiselect__tags').click();
  const input = multiselect.locator('input.multiselect__input');
  await expect(input).toBeVisible();
  await input.fill(term);
  await input.press('Enter');
  await expect(group.locator('.multiselect__tag').filter({ hasText: term })).toBeVisible();
};

const goToSearch = async (page, browserPath) => {
  await page.goto(browserPath);
  await waitForBrowserReady(page);
  await page.getByRole('button', { name: /^search$/i }).click();
  await waitForBrowserReady(page);
};

const goToCollectionSearchTab = async (page, browserPath) => {
  await goToSearch(page, browserPath);
  await page.getByRole('tab', { name: /search for collections/i }).click();
  await waitForBrowserReady(page);
};

const navigateIntoCollection = async (page, title) => {
  const link = page.getByText(title, { exact: false }).first();
  await expect(link).toBeVisible();
  await link.click();
  await waitForBrowserReady(page);
};

// The query of the next request to the given URL, for GET and POST requests
const nextSearchQuery = async (page, urlPart, submit) => {
  const request = page.waitForRequest(r => r.url().includes(urlPart));
  await submit();
  const req = await request;
  if (req.method() === 'POST') {
    return JSON.parse(req.postData() || '{}');
  }
  return Object.fromEntries(new URL(req.url()).searchParams);
};

// Add a CQL filter row for the "Identifier" queryable in the visible filter form
const addIdentifierFilter = async (page) => {
  const addFilter = page.getByRole('button', { name: /add filter/i }).first();
  await expect(addFilter).toBeVisible();
  await addFilter.click();
  await page.getByRole('menuitem', { name: /identifier/i }).first().click();
  await expect(page.locator('.additional-filters .queryable-group').first()).toBeVisible();
};

test.describe('Search filter carry-over workflows', () => {
  let api;
  let BROWSER_PATH;

  test.beforeEach(async ({ worker }) => {
    api = API.minimalApi({}, { defaultLimit: 10 });

    const alpha = api.addCollection('alpha').setMetadata({ title: 'Alpha Collection' });
    const beta = api.addCollection('beta').setMetadata({ title: 'Beta Collection' });

    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension()
      .addFilterExtension();

    api.addManyItems(alpha, 3);
    api.addManyItems(beta, 3);

    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search');
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search#free-text');
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search#filter');
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search#sort');
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/item-search#free-text');
    api.root.addConformsTo('http://www.opengis.net/spec/cql2/1.0/conf/cql2-text');
    api.root.addConformsTo('http://www.opengis.net/spec/ogcapi-features-3/1.0/conf/features-filter');

    // The Collections search form discovers queryables via the /collections
    // response; Alpha supports the same queryables, Beta has none.
    const queryablesUrl = api.root.getAbsoluteUrl() + 'queryables';
    const queryablesLink = { rel: 'queryables', href: queryablesUrl, type: 'application/schema+json' };
    api.collections.addLink(queryablesLink);
    alpha.addLink(queryablesLink);

    await api.createServer(worker);
    BROWSER_PATH = api.root.getBrowserPath();
  });

  test('CQL filter is rebuilt with real operators when the collection supports it', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Add a CQL filter on the Identifier queryable and submit', async () => {
      await addIdentifierFilter(page);
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Navigate into the collection that supports the queryable', async () => {
      await navigateIntoCollection(page, 'Alpha Collection');
    });

    await test.step('Filter panel opens automatically instead of filtering silently', async () => {
      await expect(page.getByRole('button', { name: /hide filters/i })).toBeVisible();
    });

    await test.step('The carried filter is shown in the item filter form and nothing is reported as dropped', async () => {
      await expect(page.locator('#itemFilter .additional-filters .queryable-group')).toHaveCount(1);
      await expect(page.locator('.alert-warning')).toHaveCount(0);
    });

    await test.step('Submitting the item search sends the carried filter', async () => {
      const query = await nextSearchQuery(page, '/collections/alpha/items', () => page.getByRole('button', { name: /submit/i }).click());
      expect(query['filter-lang']).toBe('cql2-text');
      expect(query.filter).toMatch(/^id /);
    });

    await test.step('The collection search keeps its filter', async () => {
      await page.getByRole('button', { name: /^search$/i }).click();
      await waitForBrowserReady(page);
      await page.getByRole('tab', { name: /search for collections/i }).click();
      const collectionsTab = page.getByRole('tabpanel', { name: /search for collections/i });
      await expect(collectionsTab.locator('.additional-filters .queryable-group')).toHaveCount(1);
    });
  });

  test('Sort selection is carried into the item search form on tab switch', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Add a free-text term and select a sort field', async () => {
      await addFreeTextTerm(page, 'sentinel');
      const sortSelect = page.locator('.sort .multiselect').first();
      await sortSelect.locator('.multiselect__select').click();
      const sortInput = sortSelect.locator('input.multiselect__input');
      await sortInput.fill('created');
      await sortInput.press('Enter');
    });

    await test.step('Switch to the Items tab — the sort is shown in the form', async () => {
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
      const itemsTab = page.getByRole('tabpanel', { name: /search for items/i });
      await expect(itemsTab.locator('.sort .multiselect__single').first()).toContainText(/created/i);
    });

    await test.step('Submitting the item search sends the sort translated to the item property', async () => {
      const itemsTab = page.getByRole('tabpanel', { name: /search for items/i });
      const query = await nextSearchQuery(page, '/search', () => itemsTab.getByRole('button', { name: /submit/i }).click());
      // Collections sort by `created`, items by `properties.created`
      expect(JSON.stringify(query.sortby)).toContain('properties.created');
    });
  });

  test('CQL filter dropped at one collection is available again at another', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Add a CQL filter and submit', async () => {
      await addIdentifierFilter(page);
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Navigate into the collection without queryables', async () => {
      await navigateIntoCollection(page, 'Beta Collection');
    });

    await test.step('The filter is dropped and named in the banner', async () => {
      const banner = page.locator('.alert-warning').first();
      await expect(banner).toBeVisible();
      await expect(banner).toContainText(/identifier/i);
      await expect(page.locator('#itemFilter .additional-filters .queryable-group')).toHaveCount(0);
    });

    await test.step('Return to the still-shown search results and open the other collection', async () => {
      // The search results are restored when going back
      await page.goBack();
      await waitForBrowserReady(page);
      await navigateIntoCollection(page, 'Alpha Collection');
    });

    await test.step('The filter is carried over again — it was not destroyed at the first collection', async () => {
      await expect(page.locator('#itemFilter .additional-filters .queryable-group')).toHaveCount(1);
      await expect(page.locator('.alert-warning')).toHaveCount(0);
      const query = await nextSearchQuery(page, '/collections/alpha/items', () => page.getByRole('button', { name: /submit/i }).click());
      expect(query.filter).toMatch(/^id /);
    });
  });

  test('Search results are restored when returning to the Search page', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Execute a collection search', async () => {
      await addFreeTextTerm(page, 'sentinel');
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
      await expect(page.getByText('Alpha Collection', { exact: false }).first()).toBeVisible();
    });

    await test.step('Open a result and go back via the browser history', async () => {
      await navigateIntoCollection(page, 'Alpha Collection');
      await page.goBack();
      await waitForBrowserReady(page);
    });

    await test.step('The results are shown again without re-submitting', async () => {
      await expect(page.getByText('Alpha Collection', { exact: false }).first()).toBeVisible();
      await expect(page.getByText('Beta Collection', { exact: false }).first()).toBeVisible();
      // The search form still shows the criteria
      await expect(page.locator('.filter-freetext .multiselect__tag').filter({ hasText: 'sentinel' }).first()).toBeVisible();
    });
  });

  test('Collection search form keeps its state when switching tabs back and forth', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Add a free-text term on the Collections tab', async () => {
      await addFreeTextTerm(page, 'landsat');
    });

    await test.step('Switch to the Items tab — the term is carried over', async () => {
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
      // The API supports item-search free-text, so the term is carried
      const itemsTab = page.getByRole('tabpanel', { name: /search for items/i });
      await expect(itemsTab.locator('.filter-freetext .multiselect__tag').filter({ hasText: 'landsat' })).toBeVisible();
    });

    await test.step('Switch back to the Collections tab — the form still has the term', async () => {
      await page.getByRole('tab', { name: /search for collections/i }).click();
      await waitForBrowserReady(page);
      const collectionsTab = page.getByRole('tabpanel', { name: /search for collections/i });
      await expect(collectionsTab.locator('.filter-freetext .multiselect__tag').filter({ hasText: 'landsat' })).toBeVisible();
    });
  });

  test('Plain browsing is unaffected by an unrelated item search', async ({ page }) => {
    await goToSearch(page, BROWSER_PATH);

    await test.step('Execute an item search with an item ID filter', async () => {
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
      await addItemIdTerm(page, 'example-item-1');
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Browse into a collection', async () => {
      await page.getByRole('button', { name: /^browse$/i }).click();
      await waitForBrowserReady(page);
      await navigateIntoCollection(page, 'Alpha Collection');
    });

    await test.step('No carry-over: no banner, filter panel stays closed', async () => {
      await expect(page.getByRole('button', { name: /show filters/i })).toBeVisible();
      await expect(page.locator('.alert-warning')).toHaveCount(0);
    });

    await test.step('The item search is untouched', async () => {
      await page.getByRole('button', { name: /^search$/i }).click();
      await waitForBrowserReady(page);
      await page.getByRole('tab', { name: /search for items/i }).click();
      await expect(page.locator('.filter-item-id .multiselect__tag').filter({ hasText: 'example-item-1' })).toBeVisible();
    });
  });

  test('Item filters that a collection does not support are kept, but neither applied nor reported there', async ({ page }) => {
    await goToSearch(page, BROWSER_PATH);

    await test.step('Execute an item search with filters the collections do not support', async () => {
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
      await addItemIdTerm(page, 'example-item-1');
      // The collection search form in the other tab is hidden
      const freeText = page.locator('.filter-freetext:visible .multiselect');
      await freeText.locator('.multiselect__tags').click();
      await freeText.locator('input.multiselect__input').fill('sentinel');
      await freeText.locator('input.multiselect__input').press('Enter');
      const sortSelect = page.locator('.sort:visible .multiselect');
      await sortSelect.locator('.multiselect__select').click();
      await sortSelect.locator('input.multiselect__input').fill('Title');
      await sortSelect.locator('input.multiselect__input').press('Enter');
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Browse into a collection — no unapplied changes are indicated', async () => {
      await page.getByRole('button', { name: /^browse$/i }).click();
      await waitForBrowserReady(page);
      await navigateIntoCollection(page, 'Alpha Collection');
      const toggle = page.getByRole('button', { name: /show filters/i });
      await expect(toggle).toBeVisible();
      await expect(toggle.locator('.badge', { hasText: '!' })).toHaveCount(0);
    });

    await test.step('Submit the item filter — the unsupported filters are not sent', async () => {
      await page.getByRole('button', { name: /show filters/i }).click();
      const request = page.waitForRequest(r => r.url().includes('/collections/alpha/items'));
      await page.getByRole('button', { name: /submit/i }).click();
      const url = new URL((await request).url());
      expect(url.searchParams.has('ids')).toBe(false);
      expect(url.searchParams.has('q')).toBe(false);
      expect(url.searchParams.has('sortby')).toBe(false);
    });

    await test.step('Return to the item search — the filters are still there', async () => {
      await page.getByRole('button', { name: /^search$/i }).click();
      await waitForBrowserReady(page);
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
      await expect(page.locator('.filter-item-id .multiselect__tag').filter({ hasText: 'example-item-1' })).toBeVisible();
      await expect(page.locator('.filter-freetext:visible .multiselect__tag').filter({ hasText: 'sentinel' })).toBeVisible();
      await expect(page.locator('.sort:visible .multiselect__single')).toHaveText('Title');
    });
  });

  test('Executing an own item search stops the carry-over on further navigation', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Execute a collection search with a free-text term', async () => {
      await addFreeTextTerm(page, 'sentinel');
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Navigate into a collection — the carry-over runs and reports the drop', async () => {
      await navigateIntoCollection(page, 'Alpha Collection');
      await expect(page.getByRole('button', { name: /hide filters/i })).toBeVisible();
      await expect(page.locator('.alert-warning').first()).toBeVisible();
    });

    await test.step('Take over: change the limit and execute an own item search', async () => {
      const limitInput = page.locator('.limit input').first();
      await limitInput.fill('7');
      await page.getByRole('button', { name: /submit/i }).first().click();
      await waitForBrowserReady(page);
    });

    await test.step('Navigate to another collection — the own search is preserved', async () => {
      await page.getByRole('button', { name: /^browse$/i }).click();
      await waitForBrowserReady(page);
      await navigateIntoCollection(page, 'Beta Collection');

      // No new carry-over ran and no stale banner is shown
      await expect(page.locator('.alert-warning')).toHaveCount(0);
      await page.getByRole('button', { name: /show filters/i }).click();
      await expect(page.locator('#itemFilter .limit input')).toHaveValue('7');
    });
  });

  test('Filter toggle indicates unapplied filter changes', async ({ page }) => {
    await page.goto(BROWSER_PATH);
    await waitForBrowserReady(page);
    await navigateIntoCollection(page, 'Alpha Collection');

    await test.step('Open the filter panel and change the limit without submitting', async () => {
      await page.getByRole('button', { name: /show filters/i }).click();
      await waitForBrowserReady(page);
      await page.locator('.limit input').first().fill('7');
    });

    await test.step('Close the panel — the toggle indicates unapplied changes', async () => {
      await page.getByRole('button', { name: /hide filters/i }).click();
      const toggle = page.getByRole('button', { name: /show filters/i });
      await expect(toggle).toBeVisible();
      await expect(toggle.locator('.badge', { hasText: '!' })).toBeVisible();
    });

    await test.step('Submit the filters — the indicator disappears', async () => {
      await page.getByRole('button', { name: /show filters/i }).click();
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
      await page.getByRole('button', { name: /hide filters/i }).click();
      const toggle = page.getByRole('button', { name: /show filters/i });
      await expect(toggle).toBeVisible();
      await expect(toggle.locator('.badge', { hasText: '!' })).not.toBeVisible();
    });
  });

  test('URL-provided free-text terms seed the item search form', async ({ page }) => {
    await page.goto(api.root.getSearchPath() + '?.q=sentinel');
    await waitForBrowserReady(page);

    await test.step('The Items tab form shows the term from the URL', async () => {
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
      const itemsTab = page.getByRole('tabpanel', { name: /search for items/i });
      await expect(itemsTab.locator('.filter-freetext .multiselect__tag').filter({ hasText: 'sentinel' })).toBeVisible();
    });
  });

  test('Resetting the collection search clears it and stops the carry-over', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Execute a collection search with a free-text term', async () => {
      await addFreeTextTerm(page, 'sentinel');
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Reset the collection search', async () => {
      await page.getByRole('button', { name: /reset/i }).first().click();
      await waitForBrowserReady(page);
      const collectionsTab = page.getByRole('tabpanel', { name: /search for collections/i });
      await expect(collectionsTab.locator('.filter-freetext .multiselect__tag')).toHaveCount(0);
    });

    await test.step('Navigate into a collection — nothing is carried over', async () => {
      // The results pane is empty after the reset, navigate via the catalog
      await page.getByRole('button', { name: /^browse$/i }).click();
      await waitForBrowserReady(page);
      await navigateIntoCollection(page, 'Alpha Collection');
      await expect(page.getByRole('button', { name: /show filters/i })).toBeVisible();
      await expect(page.locator('.alert-warning')).toHaveCount(0);
    });
  });
});

// The collection search results are the server's answer to a query, so the
// list must be shown as returned: no client-side re-sorting of the results and
// no redundant client-side filter bar over them (#955).
test.describe('Collection search results are server-authoritative (#955)', () => {
  let api;
  let BROWSER_PATH;

  test.beforeEach(async ({ worker }) => {
    api = API.minimalApi({}, { defaultLimit: 10, freeTextSearchEnabled: true });

    // Added in a deliberately non-alphabetical order so the order returned by
    // the server (Zulu before Alpha) differs from the default title sort, which
    // would otherwise reorder the results alphabetically.
    api.addCollection('zulu').setMetadata({ title: 'Zulu Collection' });
    api.addCollection('alpha').setMetadata({ title: 'Alpha Collection' });

    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search');
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search#free-text');

    await api.createServer(worker);
    BROWSER_PATH = api.root.getBrowserPath();
  });

  test('results preserve the API order and hide the client-side filter bar', async ({ page }) => {
    await goToCollectionSearchTab(page, BROWSER_PATH);

    await test.step('Execute a collection search', async () => {
      await page.getByRole('button', { name: /submit/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('The results keep the order returned by the API', async () => {
      const cards = page.locator('.catalogs .card-grid > *');
      await expect(cards).toHaveCount(2);
      await expect(cards.first()).toContainText('Zulu Collection');
    });

    await test.step('The redundant client-side filter bar is not shown', async () => {
      await expect(page.locator('.catalogs .catalog-filter')).toHaveCount(0);
    });

    await test.step('The list/cards view toggle stays available', async () => {
      await expect(page.locator('.catalogs header').getByRole('button', { name: /list/i })).toBeVisible();
    });
  });
});
