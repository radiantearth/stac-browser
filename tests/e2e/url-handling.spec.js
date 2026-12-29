/**
 * URL correction in the browser. The correction itself is covered by
 * tests/unit/url-handling.test.js.
 *
 * Related issue(s):
 * - https://github.com/radiantearth/stac-browser/issues/943
 */
import { test, expect } from './fixtures.js';
import { mockStacResource, waitForBrowserReady } from './helpers.js';
import API from '../fixtures/instances/api.js';

// The fixture root URL (with trailing slash, as reported by the server)
const CANONICAL = 'https://stac.example/api/';
// The same URL as a user may enter it (without trailing slash)
const ENTERED = 'https://stac.example/api';

const CANONICAL_PATH = '/external/stac.example/api/';
const ENTERED_PATH = '/external/stac.example/api';

function createApi() {
  const api = API.defaultApi();
  const collection = api.addCollection('my-collection').setMetadata({ title: 'Test Collection' });
  // Advertise free-text collection search so that the free-text field shows up
  api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search');
  api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search#free-text');
  return { api, collection };
}

function trackRootRequests(page) {
  const urls = [];
  page.on('request', request => {
    const url = request.url();
    if (url === ENTERED || url === CANONICAL) {
      urls.push(url);
    }
  });
  return urls;
}

test('keeps the free-text search field when navigating back to the root (#943)', async ({ page, worker }) => {
  const { api, collection } = createApi();
  await api.createServer(worker);
  await mockStacResource(worker, ENTERED, api.root.build());
  const rootRequests = trackRootRequests(page);

  await page.goto(ENTERED_PATH);
  await waitForBrowserReady(page);
  // The inner input of the multiselect is hidden until focused,
  // so check for presence in the DOM (gated by a v-if on the conformance classes)
  const freeText = page.locator('#catalogFreeText');
  await expect(freeText).toBeAttached();

  await page.getByRole('link', { name: new RegExp(collection.getMetadata().title) }).click();
  await waitForBrowserReady(page);
  await page.goBack();
  await waitForBrowserReady(page);

  // Back-navigation lands on the corrected URL, the root is served from the
  // cache, and the conformance classes (and thus the free-text field) survive
  await expect(page).toHaveURL(CANONICAL_PATH);
  await expect(freeText).toBeAttached();
  expect(rootRequests).toEqual([ENTERED, CANONICAL]);
});
