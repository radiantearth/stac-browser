/**
 * Widget tests.
 *
 * The widgets are configured in tests/e2e/widgets.config.js and only shown
 * for catalogs hosted at WIDGET_TEST_HOST. The conditions and the props of the
 * widgets are covered by tests/unit/widgets.test.js.
 */
import { test, expect } from './fixtures.js';
import { waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { WIDGET_TEST_HOST } from './widgets.config.js';

function createCatalog(host = WIDGET_TEST_HOST) {
  const catalog = new StaticCatalog({ url: `${host}catalog.json` });
  catalog.setMetadata({ title: 'Widget Catalog' });
  const collection = catalog.addCollection({ url: `${host}collection.json` });
  collection.setMetadata({ title: 'Widget Collection' });
  return { catalog, collection };
}

test.describe('Widgets', () => {
  test('renders custom and pre-defined widgets in their hooks', async ({ page, worker }) => {
    const { catalog } = createCatalog();
    await catalog.createServer(worker);

    await page.goto(catalog.root.getBrowserPath());
    await waitForBrowserReady(page);

    await expect(page.locator('.test-widget[data-widget="A"]')).toHaveText('Widget A');
    await expect(page.locator('.test-widget[data-widget="B"]')).toHaveText('Widget B');
    await expect(page.locator('.alert', { hasText: 'Pre-defined widget' })).toBeVisible();
    await expect(page.locator('.test-widget[data-widget="intro"]')).toHaveText('Intro end');
  });

  test('passes the asset to widgets in asset hooks', async ({ page, worker }) => {
    const { catalog } = createCatalog();
    const item = catalog.addItem({ url: `${WIDGET_TEST_HOST}item.json` });
    await catalog.createServer(worker);

    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);

    // Only shown for the JSON asset, with the asset from the hook instead of the configured one
    const widget = page.locator('.test-widget[data-widget="asset"]');
    await expect(widget).toHaveCount(1);
    await expect(widget).toHaveText(`JSON asset: ${item.data.assets.metadata.title}`);
  });
});
