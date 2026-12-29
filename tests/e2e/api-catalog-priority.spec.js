/**
 * The browse tree with the `apiCatalogPriority` config option. The option itself
 * is covered by tests/unit/api-catalog-priority.test.js.
 */
import { test, expect } from './fixtures.js';
import { configureBrowser, waitForBrowserReady } from './helpers.js';
import API from '../fixtures/instances/api.js';

test.describe('apiCatalogPriority', () => {
  function createApi() {
    const api = API.defaultApi();
    api.addCollection('api-collection').setMetadata({ title: 'API Collection' });
    api.addStaticCatalog({ url: 'static-catalog' }).setMetadata({ title: 'Static Catalog' });
    return { api };
  }

  test('childs hides API collections in the tree', async ({ page, worker }) => {
    const { api } = createApi();
    await api.createServer(worker);
    await configureBrowser(page, { apiCatalogPriority: 'childs' });

    await page.goto(api.root.getBrowserPath());
    await waitForBrowserReady(page);

    await page.getByRole('button', { name: /browse/i }).click();
    const sidebar = page.locator('#sidebar');
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByText('Static Catalog')).toBeVisible();
    await expect(sidebar.getByText('API Collection')).not.toBeVisible();
  });

  test('childs does not hide collection items in the tree (#990)', async ({ page, worker }) => {
    const { api } = createApi();
    const collection = api.addCollection('items-collection').setMetadata({ title: 'Items Collection' });
    // The child link makes the collection appear in the tree despite the childs priority
    api.root.addChildLink(collection);
    api.addItem(collection, 'item-1');
    await api.createServer(worker);
    await configureBrowser(page, { apiCatalogPriority: 'childs' });

    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);

    await page.getByRole('button', { name: /browse/i }).click();
    const sidebar = page.locator('#sidebar');
    await expect(sidebar).toBeVisible();

    // Clicking the active node toggles it open
    await sidebar.getByRole('button', { name: 'Items Collection' }).click();
    await expect(sidebar.getByText('item-1')).toBeVisible();
    await expect(sidebar.getByText('No children available.')).not.toBeVisible();
  });
});
