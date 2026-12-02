/**
 * STAC API search page tests.
 *
 * Verifies the global item search: filter inputs (datetime, bbox, collection ID,
 * item ID, sort, limit), bbox validation, result rendering, empty-result state,
 * and form reset.
 */
import { test, expect } from './fixtures.js';
import API from '../fixtures/instances/api.js';
import { waitForBrowserReady, waitForSearchPost, waitForMapReady, waitForBboxInputsPopulated } from './helpers.js';
import { commitToStore } from '../helpers/store.js';

const enableSpatialExtentInputs = async (page) => {
  const enableSpatialCheckbox = page.getByRole('checkbox', { name: /filter by spatial extent/i });
  await enableSpatialCheckbox.check();
  const southLatInput = page.getByLabel(/south latitude/i);
  await expect(southLatInput).toBeVisible();
  return southLatInput;
};

const fillBboxInputs = async (page, values) => {
  const westLonInput = page.getByLabel(/west longitude/i);
  const southLatInput = page.getByLabel(/south latitude/i);
  const eastLonInput = page.getByLabel(/east longitude/i);
  const northLatInput = page.getByLabel(/north latitude/i);
  
  if (values.westLon !== null && values.westLon !== undefined) {
    await westLonInput.fill(values.westLon);
  }
  if (values.southLat !== null && values.southLat !== undefined) {
    await southLatInput.fill(values.southLat);
  }
  if (values.eastLon !== null && values.eastLon !== undefined) {
    await eastLonInput.fill(values.eastLon);
  }
  if (values.northLat !== null && values.northLat !== undefined) {
    await northLatInput.fill(values.northLat);
  }
};

test.describe('STAC Browser Search page', () => {
  let api;
  let SEARCH_PATH;
  
  test.beforeEach(async ({ worker }) => {
    api = API.minimalApi(
      {},
      {
        defaultLimit: 5,
        prevLinkEnabled: true,
        firstLinkEnabled: true,
        lastLinkEnabled: true
      });
    let collection1 = api.addCollection('collection1')
      .setMetadata({ title: 'Test Collection 1' });
    let collection2 = api.addCollection('collection2')
      .setMetadata({ title: 'Test Collection 2' });
    api.addManyItems(collection1, 50);
    api.addManyItems(collection2, 10);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
      
    await api.createServer(worker);
    SEARCH_PATH = api.root.getSearchPath();
  });
    
  test('Should load the Search page successfully', async ({ page }) => {
    // Navigate to the search page
    await page.goto(SEARCH_PATH);
    await waitForBrowserReady(page);
      
    // Verify the page loads without errors
    await expect(page.getByRole('heading', { name: 'Search' }), 'search heading should be visible').toBeVisible();
  });
    
  test('Search with default selection should have empty POST body', async ({ page }) => {
    await page.goto(SEARCH_PATH);
      
    const requestPromise = waitForSearchPost(page);
      
    await test.step('Submit search with default selection', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
        
      // Submit search with default selection
      await submitButton.click();
    });
      
    await test.step('Verify POST body is empty', async () => {
      const { body } = await requestPromise;
      expect(body).toEqual({});
    });
      
  });
    
  test('Search with temporal extent selection should have valid POST body', async ({ page }) => {
    await page.goto(SEARCH_PATH);
    await waitForBrowserReady(page);
      
    await test.step('Enter a temporal extent', async () => {
      const temporalInput = page.getByPlaceholder(/select date range/i);
        
      await temporalInput.click();
      await temporalInput.fill('2025-01-01 - 2026-12-31');
        
        
    });
      
    await test.step('Submit search and verify POST body contains correct datetime', async () => {
      const requestPromise = waitForSearchPost(page);
      const submitButton = page.getByRole('button', { name: /submit/i });
      await submitButton.click();
        
      const { body } = await requestPromise;
      expect(body.datetime).toContain('2025-01-01');
      expect(body.datetime).toContain('2026-12-31');
    });
  });

  test('Picked days cover the whole first and last day', async ({ page }) => {
    await page.goto(SEARCH_PATH);
    await waitForBrowserReady(page);

    await page.getByPlaceholder(/select date range/i).click();
    // Days of the first calendar come first in the DOM, e.g. data-test-id="dp-2026-11-01"
    const day = (dd) => page.locator(`.dp__menu [data-test-id^="dp-"][data-test-id$="-${dd}"]`).first();
    await day('01').click();
    await day('15').click();

    const requestPromise = waitForSearchPost(page);
    await page.getByRole('button', { name: /submit/i }).click();
    const { body } = await requestPromise;
    expect(body.datetime).toMatch(/^\d{4}-\d{2}-01T00:00:00.000Z\/\d{4}-\d{2}-15T23:59:59.000Z$/);
  });

  test('Date picker menu does not open above the page on small screens', async ({ page }) => {
    await page.goto(SEARCH_PATH);
    await waitForBrowserReady(page);

    // Leave too little room below the input, so that the menu fits on neither side
    const input = page.getByPlaceholder(/select date range/i);
    const { y, height } = await input.boundingBox();
    await page.setViewportSize({ width: 1280, height: Math.round(y + height + 150) });

    await input.click();
    const menu = page.locator('.dp__menu');
    await expect(menu).toBeVisible();
    const { y: menuTop } = await menu.boundingBox();
    expect(menuTop).toBeGreaterThanOrEqual(0);
  });

  test('Date picker menu opens above the input if it only fits there', async ({ page }) => {
    await page.goto(SEARCH_PATH);
    await waitForBrowserReady(page);

    // Move the input down and leave too little room below it
    await page.addStyleTag({ content: 'body { padding-top: 600px; }' });
    const input = page.getByPlaceholder(/select date range/i);
    const { y, height } = await input.boundingBox();
    await page.setViewportSize({ width: 1280, height: Math.round(y + height + 150) });

    await input.click();
    const menu = page.locator('.dp__menu');
    await expect(menu).toBeVisible();
    // Wait until the opening transition has finished
    await expect.poll(async () => {
      const { y: menuTop, height: menuHeight } = await menu.boundingBox();
      return menuTop + menuHeight;
    }).toBeLessThanOrEqual(y);
    expect((await menu.boundingBox()).y).toBeGreaterThanOrEqual(0);
  });
    
  test('Search with spatial extent via map click should have valid POST body', async ({ page }) => {
    await page.goto(SEARCH_PATH);
      
    await test.step('Enable spatial extent selection and click on map to create bounding box', async () => {
      const enableSpatialCheckbox = page.getByRole('checkbox', { name: /filter by spatial extent/i });
      await enableSpatialCheckbox.check();
        
      const mapViewport = await waitForMapReady(page);
        
      // The OL ExtentInteraction is registered asynchronously after the
      // viewport appears (basemap module imports must complete first).
      // Retry the click until the interaction picks it up.
      const southLatInput = page.getByLabel(/south latitude/i);
      await expect(async () => {
        const val = await southLatInput.inputValue();
        if (!val) {
          await mapViewport.click({ position: { x: 300, y: 200 } });
        }
        await expect(southLatInput).not.toHaveValue('', { timeout: 1000 });
      }).toPass({ timeout: 15000 });
        
      await waitForBboxInputsPopulated(page);
    });
      
    await test.step('Submit search and verify POST body contains a bbox', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      const requestPromise = waitForSearchPost(page);
        
      await submitButton.click();
        
      const { body } = await requestPromise;
      expect(body.bbox).toHaveLength(4);
      expect(body.bbox[0]).toBeLessThan(body.bbox[2]);
      expect(body.bbox[1]).toBeLessThan(body.bbox[3]);
    });
  });
    
  test('Search with spatial extent selection via manual input should have valid POST body', async ({ page }) => {
    await page.goto(SEARCH_PATH);
      
    await test.step('Enable spatial extent selection and fill in bounding box values', async () => {
      const enableSpatialCheckbox = page.getByRole('checkbox', { name: /filter by spatial extent/i });
        
      await enableSpatialCheckbox.check();
        
      // Gate on the map, not `networkidle`: OpenLayers keeps streaming basemap
      // tiles, so the network may never go idle.
      await waitForMapReady(page);
        
      const westLonInput = page.getByLabel(/west longitude/i);
      const southLatInput = page.getByLabel(/south latitude/i);
      const eastLonInput = page.getByLabel(/east longitude/i);
      const northLatInput = page.getByLabel(/north latitude/i);
        
      // Fill in bounding box values
      await westLonInput.fill('-116.1');
      await southLatInput.fill('44.3');
      await eastLonInput.fill('-104');
      await northLatInput.fill('49');
      await northLatInput.blur();
        
      // Wait for all inputs to be populated
      await waitForBboxInputsPopulated(page);
    });
      
    await test.step('Submit search and verify POST body contains correct bbox', async () => {       
      const requestPromise = waitForSearchPost(page);
      const submitButton = page.getByRole('button', { name: /submit/i });
      await submitButton.click();
        
      const { body } = await requestPromise;
        
      // use toBeCloseTo for floating point comparisons
      expect(body.bbox[0]).toBeCloseTo(-116.1, 2);
      expect(body.bbox[1]).toBeCloseTo(44.3, 2);
      expect(body.bbox[2]).toBeCloseTo(-104, 2);
      expect(body.bbox[3]).toBeCloseTo(49, 2);
    });
  });
    
  test('Manual spatial extent shows incomplete error', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Enter 3 of 4 bounding box values', async () => {
      await enableSpatialExtentInputs(page);
      // Fill page with values
      await fillBboxInputs(page, {
        westLon: '-116.1',
        southLat: '44.3',
        eastLon: '-104',
        northLat: '60.0'
      });
      // Remove a value
      await fillBboxInputs(page, {
        southLat: ''
      });
    });
      
    await test.step('Verify error message appears with correct text', async () => {
      await page.getByLabel(/south latitude/i).blur();
        
      await expect(page.getByText(/Coordinate is missing/i)).toBeVisible();
    });
  });
    
  test('Manual spatial extent shows invalid latitude error', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await enableSpatialExtentInputs(page);
      
    await fillBboxInputs(page, {
      westLon: '-116.1',
      southLat: '-100',
      eastLon: '-104',
      northLat: '49'
    });
      
    await page.getByLabel(/north latitude/i).blur();
      
    await expect(page.getByText(/Latitude must be between -90 and 90/i)).toBeVisible();
  });
    
  test('Manual spatial extent shows latitude order error', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Test south latitude > north latitude error', async () => {
      await enableSpatialExtentInputs(page);
        
      await fillBboxInputs(page, {
        westLon: '-116.1',
        southLat: '49',
        eastLon: '-104',
        northLat: '44.3'
      });
        
      await page.getByLabel(/north latitude/i).blur();
        
      await expect(page.getByText(/South Latitude must be less than North Latitude/i)).toBeVisible();
    });
  });
    
  test('Manual spatial extent shows longitude order error when west is east of east', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Test west longitude > east longitude error (both negative)', async () => {
      await enableSpatialExtentInputs(page);
        
      await fillBboxInputs(page, {
        westLon: '-80',
        southLat: '10',
        eastLon: '-120',
        northLat: '20'
      });
        
      await page.getByLabel(/north latitude/i).blur();
        
      await expect(page.getByText(/West Longitude must be less than East Longitude/i)).toBeVisible();
    });
  });
    
  test('Manual spatial extent allows antimeridian crossing (positive west, negative east)', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Allow west > east when crossing antimeridian', async () => {
      await enableSpatialExtentInputs(page);
        
      await fillBboxInputs(page, {
        westLon: '170',
        southLat: '-10',
        eastLon: '-170',
        northLat: '10'
      });
        
      await page.getByLabel(/north latitude/i).blur();
        
      await expect(page.getByText(/West Longitude must be less than East Longitude/i)).toHaveCount(0);
    });
  });
    
    
  test('Search with Collection ID should have valid POST body', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Select a collection from the dropdown', async () => {
      const collectionSelect = page.locator('.filter-collection .multiselect');
      await collectionSelect.click();
        
      // Wait for collection options to be loaded from the /collections endpoint
      const option = collectionSelect.locator('.multiselect__option', { hasText: 'Test Collection 1' });
      await option.waitFor({ state: 'visible', timeout: 10000 });
      await option.click();
    });
      
    await test.step('Submit search and verify POST body contains collection ID', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      const requestPromise = waitForSearchPost(page);
      await submitButton.click();
        
      const { body } = await requestPromise;
      expect(body.collections).toContain('collection1');
    });
  });
    
  test('search with Item ID should have valid POST body', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Enter an item ID', async () => {
      const itemIdsGroup = page.locator('.filter-item-id');
      const multiselect = itemIdsGroup.locator('.multiselect');
        
      // Click the visible tags/placeholder area to activate
      await multiselect.locator('.multiselect__tags').click();
        
      const idInput = multiselect.locator('input.multiselect__input');
      await expect(idInput).toBeVisible();
        
      await idInput.fill('test123');
      await idInput.press('Enter');
    });
      
    await test.step('Submit search and verify POST body contains item ID', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      const requestPromise = waitForSearchPost(page);
      await submitButton.click();
        
      const { body } = await requestPromise;
      expect(body.ids).toContain('test123');
    });
  });
    
  test('search with Sort should have valid POST body', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Select to sort by title field', async () => {
      const sortSelect = page.locator('.sort .multiselect');
      await sortSelect.locator('.multiselect__select').click();
        
      const sortInput = sortSelect.locator('input.multiselect__input');
      await sortInput.fill('title');
      await sortInput.press('Enter');
    });
      
    await test.step('Submit search and verify POST body contains sortby field', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      const requestPromise = waitForSearchPost(page);
      await submitButton.click();
        
      const { body } = await requestPromise;
      expect(body.sortby).toHaveLength(1);
      expect(body.sortby[0].field).toBe('properties.title');
      expect(body.sortby[0].direction).toBe('asc');
    });
  });
    
  test('search without selected sort uses the configured default sort', async ({ page }) => {
    await page.goto(api.root.getBrowserPath());
    await commitToStore(page, 'config', { defaultItemSort: '-properties.datetime' });
    // Navigate within the app so that the configured default sort is kept
    await page.evaluate((path) => {
      document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$router.push(path);
    }, SEARCH_PATH);

    await expect(page.locator('.sort .multiselect__single')).toHaveText('Default (Time of Data, Descending)');
    const requestPromise = waitForSearchPost(page);
    await page.getByRole('button', { name: /submit/i }).click();
    const { body } = await requestPromise;
    expect(body.sortby).toEqual([{ field: 'properties.datetime', direction: 'desc' }]);
  });

  test('search with item limit should have valid POST body', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Set limit of 99 items per', async () => {
      const limitInput = page.getByLabel(/items per page/i);
      await limitInput.fill('99');
    });
      
    await test.step('Submit search and verify POST body contains limit', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      const requestPromise = waitForSearchPost(page);
      await submitButton.click();
        
      const { body } = await requestPromise;
      expect(body.limit).toBe(99);
    });
  });
    
  test('search results render item cards with correct titles', async ({ page }) => {
    await page.goto(SEARCH_PATH);
      
    await test.step('Submit search and wait for results', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      await submitButton.click();
        
      // Wait for item cards to appear
      await expect(page.locator('.item-card')).toHaveCount(5);
    });
      
    await test.step('Verify each result item title is displayed', async () => {
      await expect(page.locator('.item-card').nth(0).locator('.stac-link .title')).toHaveText('example-item-0');
      await expect(page.locator('.item-card').nth(1).locator('.stac-link .title')).toHaveText('example-item-1');
      await expect(page.locator('.item-card').nth(2).locator('.stac-link .title')).toHaveText('example-item-2');
      await expect(page.locator('.item-card').nth(4).locator('.stac-link .title')).toHaveText('example-item-4');
    });
  });
    
  test('search results show "no items found" when response is empty', async ({ page, worker }) => {
    // override setup
    api = API.minimalApi();
    api.addCollection('collection')
      .setMetadata({ title: 'Empty Collection' });
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
      
    await api.createServer(worker);
    await page.goto(SEARCH_PATH);
      
    await test.step('Submit search with default filters', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      await submitButton.click();
    });
      
    await test.step('Verify "no items found" message appears', async () => {
      await expect(page.getByText(/no items found for the given filters/i)).toBeVisible();
    });
      
    await test.step('Verify no item cards are rendered', async () => {
      await expect(page.locator('.item-card')).toHaveCount(0);
    });
  });
    
  test('search results display matched item count', async ({ page, worker }) => {
    // override setup
    api = API.minimalApi({}, {
      defaultLimit: 100,
      prevLinkEnabled: true,
      firstLinkEnabled: true,
      lastLinkEnabled: true
    });
    const collection1 = api.addCollection('collection1')
      .setMetadata({ title: 'Test Collection 1' });
    api.addManyItems(collection1, 9);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
      
    await api.createServer(worker);
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Submit search and wait for results', async () => {
      const submitButton = page.getByRole('button', { name: /submit/i });
      await submitButton.click();
        
      await expect(page.locator('.item-card')).toHaveCount(9);
    });
      
    await test.step('Verify items count badge is displayed', async () => {
      // The Items section shows a count badge next to the heading
      const itemsHeading = page.locator('.items header');
      await expect(itemsHeading.locator('.badge')).toContainText('9');
    });
  });
    
  test('Reset button clears all filters and re-submits with empty body', async ({ page }) => {
      
    await page.goto(SEARCH_PATH);
      
    await test.step('Fill in filters before resetting', async () => {
      // Set a limit so the body is non-empty
      const limitInput = page.getByLabel(/items per page/i);
      await limitInput.fill('5');
        
      // Submit to confirm the filters are applied
      const requestPromise = waitForSearchPost(page);
      await page.getByRole('button', { name: /submit/i }).click();
      const { body } = await requestPromise;
      expect(body.limit).toBe(5);
    });
      
    await test.step('Click Reset then re-submit and verify empty body', async () => {
      await page.getByRole('button', { name: /reset/i }).click();
        
      const requestPromise = waitForSearchPost(page);
      await page.getByRole('button', { name: /submit/i }).click();
      const { body } = await requestPromise;
      expect(body).toEqual({});
    });
  });

  test('Search results can be paginated with Next and Previous buttons', async ({ page, worker }) => {
    //override default api
    api = API.minimalApi(
      {},
      {
        defaultLimit: 5,
        prevLinkEnabled: true,
        firstLinkEnabled: true,
        lastLinkEnabled: true
      });
    let collection = api.addCollection('collection')
      .setMetadata({ title: 'Test Collection 1' });
    api.addManyItems(collection, 13);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
        
    await api.createServer(worker);
        
    await page.goto(SEARCH_PATH);
        
    const itemCards = page.locator('.item-card');
    const nextButton = page.getByRole('button', { name: /next/i }).first();
    const prevButton = page.getByRole('button', { name: /previous/i }).first();
        
    await test.step('Submit search and verify first page shows 5 items', async () => {
      await page.getByRole('button', { name: /submit/i }).click();
      await expect(itemCards).toHaveCount(5);
    });
        
    await test.step('Next button is enabled, Previous is disabled on first page', async () => {
      await expect(nextButton).toBeEnabled();
      await expect(prevButton).toBeDisabled();
    });
        
    await test.step('Click Next and verify second page shows 5 items', async () => {
      await nextButton.click();
      await expect(itemCards).toHaveCount(5);
    });
        
    await test.step('Both Next and Previous are enabled on middle page', async () => {
      await expect(nextButton).toBeEnabled();
      await expect(prevButton).toBeEnabled();
    });
        
    await test.step('Click Next and verify third page shows 3 items', async () => {
      await nextButton.click();
      await expect(itemCards).toHaveCount(3);
    });
        
    await test.step('Previous is enabled, Next is disabled on last page', async () => {
      await expect(prevButton).toBeEnabled();
      await expect(nextButton).toBeDisabled();
    });
        
    await test.step('Click Previous and verify middle page items are restored', async () => {
      await prevButton.click();
      await expect(itemCards).toHaveCount(5);
      await expect(nextButton).toBeEnabled();
      await expect(prevButton).toBeEnabled();
    });
  });
      
  test('Search results can be paginated with First and Last buttons', async ({ page, worker }) => {
    //override default api
    api = API.minimalApi(
      {},
      {
        defaultLimit: 5,
        prevLinkEnabled: true,
        firstLinkEnabled: true,
        lastLinkEnabled: true
      }
    );
    let collection = api.addCollection('collection')
      .setMetadata({ title: 'Test Collection 1' });
    api.addManyItems(collection, 13);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
        
    await api.createServer(worker);
        
        
    await page.goto(SEARCH_PATH);
        
    const itemCards = page.locator('.item-card');
    const firstButton = page.getByRole('button', { name: /first/i }).first();
    const lastButton = page.getByRole('button', { name: /last/i }).first();
    const nextButton = page.getByRole('button', { name: /next/i }).first();
    const prevButton = page.getByRole('button', { name: /previous/i }).first();
        
    await test.step('Submit search and verify first page', async () => {
      await page.getByRole('button', { name: /submit/i }).click();
      await expect(itemCards).toHaveCount(5);
    });
        
    await test.step('First is disabled, Last is visible on first page', async () => {
      await expect(firstButton).toBeDisabled();
      await expect(lastButton).toBeEnabled();
    });
        
    await test.step('Click Last to jump to the last page', async () => {
      await lastButton.click();
      await expect(itemCards).toHaveCount(3);
      await expect(nextButton).toBeDisabled();
      await expect(prevButton).toBeEnabled();
      await expect(firstButton).toBeEnabled();
    });
        
    await test.step('Click First to jump back to the first page', async () => {
      await firstButton.click();
      await expect(itemCards).toHaveCount(5);
      await expect(nextButton).toBeEnabled();
      await expect(prevButton).toBeDisabled();
      await expect(firstButton).toBeDisabled();
    });
        
    await test.step('Navigate to middle page and verify First/Last both enabled', async () => {
      await nextButton.click();
      await expect(itemCards).toHaveCount(5);
      await expect(firstButton).toBeEnabled();
      await expect(lastButton).toBeEnabled();
    });
        
    await test.step('Click Last from middle page skips to last page', async () => {
      await lastButton.click();
      await expect(itemCards).toHaveCount(3);
      await expect(nextButton).toBeDisabled();
      await expect(firstButton).toBeEnabled();
    });
        
    await test.step('Click First from last page skips to first page', async () => {
      await firstButton.click();
      await expect(itemCards).toHaveCount(5);
      await expect(prevButton).toBeDisabled();
      await expect(firstButton).toBeDisabled();
    });
  });
  test('Catalog search results preserve applied filters when paginating', async ({ page, worker }) => {
    api = API.minimalApi({}, {
      defaultLimit: 5,
      prevLinkEnabled: true,
      firstLinkEnabled: true,
      lastLinkEnabled: true
    });
    let collection = api.addCollection('collection').setMetadata({ title: 'Test Collection' });
    api.addManyItems(collection, 13);
    api.addCollectionsExtension().addItemsExtension().addSearchExtension();
    await api.createServer(worker);
    await page.goto(SEARCH_PATH);

    await test.step('Apply a limit filter and submit', async () => {
      const limitInput = page.getByLabel(/items per page/i);
      await limitInput.fill('5');
      
      const requestPromise = waitForSearchPost(page);
      await page.getByRole('button', { name: /submit/i }).click();
      
      const { body } = await requestPromise;
      expect(body.limit).toBe(5);
    });

    await test.step('Click Next and verify the filter is still applied', async () => {
      const nextButton = page.getByRole('button', { name: /next/i }).first();
      
      const nextRequestPromise = page.waitForRequest(req =>
        (req.resourceType() === 'xhr' || req.resourceType() === 'fetch') &&
        req.url().includes('/search')
      );
      
      await nextButton.click();
      
      const req = await nextRequestPromise;
      
      if (req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        expect(body.limit).toBe(5);
      } else {
        expect(req.url()).toContain('limit=5');
      }
    });
  });
  test('Collection search preserves applied filters when paginating', async ({ page, worker }) => {
    api = API.minimalApi({}, {
      defaultLimit: 5,
      prevLinkEnabled: true,
      firstLinkEnabled: true,
      lastLinkEnabled: true
    });
    const collection = api.addCollection('collection1').setMetadata({ title: 'Test Collection 1' });
    
    api.addManyItems(collection, 13);
    
    api.addCollectionsExtension().addItemsExtension().addSearchExtension();
    await api.createServer(worker);
    
    await page.goto(api.root.getBrowserPath());
    await waitForBrowserReady(page);

    const collectionLink = page.getByText('Test Collection 1', { exact: false }).first();
    await expect(collectionLink).toBeVisible();
    await collectionLink.click();
    await waitForBrowserReady(page);
    
    await expect(page.getByRole('heading', { name: /Test Collection 1/i })).toBeVisible();

    await test.step('Apply a limit filter in the collection', async () => {
      const filterToggle = page.getByRole('button', { name: /show filters/i });
      if (await filterToggle.isVisible()) {
        await filterToggle.click();
      }

      const firstSearchPromise = page.waitForRequest(req => {
        if (!(req.resourceType() === 'xhr' || req.resourceType() === 'fetch')) {
          return false;
        }
        if (!(req.url().includes('/items') || req.url().includes('/search'))) {
          return false;
        }
        if (req.url().includes('limit=3')) {
          return true;
        }
        if (req.method() === 'POST' && req.postData()) {
          try {
            return JSON.parse(req.postData()).limit === 3;
          } catch {
            return false;
          }
        }
        return false;
      });
      
      const limitInput = page.getByLabel(/items per page/i);
      await limitInput.fill('3');
      
      await page.getByRole('button', { name: /submit/i }).click();
      await firstSearchPromise;
    });

    await test.step('Click Next page and verify limit filter is preserved', async () => {
      const nextPagePromise = page.waitForRequest(req => {
        if (!(req.resourceType() === 'xhr' || req.resourceType() === 'fetch')) {
          return false;
        }
        if (!(req.url().includes('/items') || req.url().includes('/search'))) {
          return false;
        }
        if (req.url().includes('limit=3')) {
          return true;
        }
        if (req.method() === 'POST' && req.postData()) {
          try {
            return JSON.parse(req.postData()).limit === 3;
          } catch {
            return false;
          }
        }
        return false;
      });
      
      const nextButton = page.getByRole('button', { name: /next/i }).first();
      await nextButton.click();
      
      const nextReq = await nextPagePromise;
      expect(nextReq.url()).toContain('limit=3');
    });
  });
  test('Reset button clears filters inside a specific Collection', async ({ page, worker }) => {
    api = API.minimalApi();
    const collection = api.addCollection('collection1').setMetadata({ title: 'Test Collection 1' });
    api.addManyItems(collection, 5);
    api.addCollectionsExtension().addItemsExtension().addSearchExtension();
    await api.createServer(worker);
    
    await page.goto(api.root.getBrowserPath());
    await waitForBrowserReady(page);
    
    const collectionLink = page.getByText('Test Collection 1', { exact: false }).first();
    await expect(collectionLink).toBeVisible();
    await collectionLink.click();
    await waitForBrowserReady(page);
    await test.step('Apply a filter to the collection items', async () => {
      const filterToggle = page.getByRole('button', { name: /show filters/i });
      if (await filterToggle.isVisible()) {
        await filterToggle.click();
      }

      const limitInput = page.getByLabel(/items per page/i);
      await limitInput.fill('6');
      
      const searchPromise = page.waitForRequest(req => {
        if (!(req.resourceType() === 'xhr' || req.resourceType() === 'fetch')) {
          return false;
        }
        if (req.url().includes('limit=6')) {
          return true;
        }
        if (req.method() === 'POST' && req.url().includes('/search') && req.postData()) {
          try {
            return JSON.parse(req.postData()).limit === 6;
          } catch {
            return false;
          }
        }
        return false;
      });
      await page.getByRole('button', { name: /submit/i }).click();
      await searchPromise;
    });

    await test.step('Click Reset and verify the filter is removed', async () => {
      await page.getByRole('button', { name: /reset/i }).click();
      
      const limitInput = page.getByLabel(/items per page/i);
      await expect(limitInput).toHaveValue(''); 
      
      const resetSearchPromise = page.waitForRequest(req => req.url().includes('/items'));
      await page.getByRole('button', { name: /submit/i }).click();
      
      const resetReq = await resetSearchPromise;
      expect(resetReq.url()).not.toMatch(/[?&]limit=/);
    });
  });
  test('Spatial extent is preserved when switching from Collections tab to Items tab', async ({ page, worker }) => {
    api = API.minimalApi(
      {},
      {
        defaultLimit: 5,
        prevLinkEnabled: true,
        firstLinkEnabled: true,
        lastLinkEnabled: true
      }
    );

    let collection1 = api.addCollection('collection1')
      .setMetadata({ title: 'Test Collection 1' });
    let collection2 = api.addCollection('collection2')
      .setMetadata({ title: 'Test Collection 2' });

    api.addManyItems(collection1, 50);
    api.addManyItems(collection2, 10);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();

    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search');

    await api.createServer(worker);

    await page.goto(api.root.getBrowserPath());
    await waitForBrowserReady(page);

    await test.step('Navigate to the Search page', async () => {
      await page.getByRole('button', { name: /^search$/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Verify both tabs are visible', async () => {
      await expect(page.getByRole('tab', { name: /search for collections/i })).toBeVisible();
      await expect(page.getByRole('tab', { name: /search for items/i })).toBeVisible();
    });

    await test.step('Enable spatial extent and fill in bbox on the Collections tab', async () => {
      const enableSpatialCheckbox = page.getByRole('checkbox', { name: /filter by spatial extent/i });
      await enableSpatialCheckbox.check();

      // Gate on the map, not `networkidle`: OpenLayers keeps streaming basemap
      // tiles, so the network may never go idle.
      await waitForMapReady(page);

      await fillBboxInputs(page, {
        westLon: '-116.1',
        southLat: '44.3',
        eastLon: '-104',
        northLat: '49'
      });

      await page.getByLabel(/north latitude/i).blur();
      await waitForBboxInputsPopulated(page);

      await expect(page.getByLabel(/west longitude/i)).toHaveValue('-116.1');
      await expect(page.getByLabel(/south latitude/i)).toHaveValue('44.3');
      await expect(page.getByLabel(/east longitude/i)).toHaveValue('-104');
      await expect(page.getByLabel(/north latitude/i)).toHaveValue('49');
    });

    await test.step('Switch to the Search for Items tab', async () => {
      await page.getByRole('tab', { name: /search for items/i }).click();
      await waitForBrowserReady(page);
    });

    await test.step('Verify bbox values are preserved on the Items tab', async () => {
      const enableSpatialCheckbox = page.getByRole('checkbox', { name: /filter by spatial extent/i });
      await expect(enableSpatialCheckbox).toBeChecked();

      await expect(page.getByLabel(/west longitude/i)).toHaveValue('-116.1');
      await expect(page.getByLabel(/south latitude/i)).toHaveValue('44.3');
      await expect(page.getByLabel(/east longitude/i)).toHaveValue('-104');
      await expect(page.getByLabel(/north latitude/i)).toHaveValue('49');
    });

    await test.step('Submit from Items tab and verify bbox is in POST body', async () => {
      const requestPromise = waitForSearchPost(page);
      await page.getByRole('button', { name: /submit/i }).click();

      const { body } = await requestPromise;
      expect(body.bbox).toHaveLength(4);
      expect(body.bbox[0]).toBeCloseTo(-116.1, 2);
      expect(body.bbox[1]).toBeCloseTo(44.3, 2);
      expect(body.bbox[2]).toBeCloseTo(-104, 2);
      expect(body.bbox[3]).toBeCloseTo(49, 2);
    });
  });
});

test.describe('STAC Browser Search page with required collections', () => {
  let SEARCH_PATH;

  test.beforeEach(async ({ worker }) => {
    const api = API.minimalApi();
    const collection1 = api.addCollection('collection1')
      .setMetadata({ title: 'Test Collection 1' });
    api.addManyItems(collection1, 5);
    api.addCollectionsExtension()
      .addItemsExtension()
      .addSearchExtension();
    api.root.addConformsTo('https://api.stacspec.org/v1.0.0/item-search#require-collections');

    await api.createServer(worker);
    SEARCH_PATH = api.root.getSearchPath();
  });

  test('Item search is only submitted once a collection is selected', async ({ page }) => {
    const searchRequests = [];
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().includes('/search')) {
        searchRequests.push(req);
      }
    });

    await page.goto(SEARCH_PATH);
    await waitForBrowserReady(page);

    const collectionGroup = page.locator('.filter-collection');
    const feedback = collectionGroup.locator('.invalid-feedback');

    await test.step('Hint that a collection is required', async () => {
      await expect(collectionGroup.locator('.form-text')).toHaveText(/select at least one collection/i);
      await expect(page.locator('.right .alert')).toHaveText(/select at least one collection/i);
    });

    await test.step('Submitting without a collection shows an error instead of searching', async () => {
      await page.getByRole('button', { name: /submit/i }).click();
      await expect(feedback).toBeVisible();
      await expect(feedback).toHaveText(/select at least one collection/i);
      await expect(collectionGroup.locator('.multiselect')).toHaveClass(/is-invalid/);
      expect(searchRequests).toHaveLength(0);
    });

    await test.step('Selecting a collection clears the error', async () => {
      const collectionSelect = collectionGroup.locator('.multiselect');
      await collectionSelect.click();
      const option = collectionSelect.locator('.multiselect__option', { hasText: 'Test Collection 1' });
      await option.waitFor({ state: 'visible', timeout: 10000 });
      await option.click();
      await expect(feedback).toBeHidden();
      await expect(collectionSelect).not.toHaveClass(/is-invalid/);
    });

    await test.step('Submitting with a collection searches', async () => {
      const requestPromise = waitForSearchPost(page);
      await page.getByRole('button', { name: /submit/i }).click();
      const { body } = await requestPromise;
      expect(body.collections).toEqual(['collection1']);
    });
  });
});

for (const timezoneId of ['UTC', 'Europe/Zurich', 'America/Los_Angeles']) {
  test.describe(`STAC Browser Search page with temporal queryables in time zone ${timezoneId}`, () => {
    test.use({ timezoneId });

    test('A typed timestamp is sent as UTC', async ({ page, worker }) => {
      const api = API.minimalApi({})
        .addCollectionsExtension()
        .addItemsExtension()
        .addSearchExtension()
        .addFilterExtension();
      const queryables = api.endpoints.find(endpoint => endpoint.data?.properties?.id).data.properties;
      queryables.acquired = { type: 'string', format: 'date-time', title: 'Acquired' };
      api.root.addConformsTo('http://www.opengis.net/spec/cql2/1.0/conf/cql2-json');
      api.addCollection('collection1');
      await api.createServer(worker);
      await page.goto(api.root.getSearchPath());

      await page.getByRole('button', { name: /add filter/i }).click();
      await page.getByRole('menuitem', { name: /acquired/i }).click();
      const input = page.locator('.queryable-row').last().locator('input');
      await input.fill('2021-03-28 02:30:00');
      await input.press('Enter');

      const requestPromise = waitForSearchPost(page);
      await page.getByRole('button', { name: /submit/i }).click();
      const { body } = await requestPromise;
      expect(JSON.stringify(body.filter)).toContain('{"timestamp":"2021-03-28T02:30:00.000Z"}');
    });
  });
}
