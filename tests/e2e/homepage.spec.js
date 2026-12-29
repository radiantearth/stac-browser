/**
* Homepage / catalog index tests.
*
* Verifies the STAC Browser landing page: catalog list rendering, search input,
* navigation to a catalog, and STAC Index entry clicks. The form, the list and the
* language chooser are covered by tests/unit/select-data-source.test.js.
*
* Fixtures: tests/fixtures/catalogs.json (synthetic STAC Index entries)
*/
import { test, expect } from './fixtures.js';
import { HOME_PATH, mockStacResource } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';
import fs from 'fs';
const catalogs = JSON.parse(fs.readFileSync(
  new URL('../fixtures/templates/catalogs.json', import.meta.url), 'utf-8'
));

test.describe('STAC Browser Data Source Selection', () => {
  // ensure every test uses the mocked STAC Index response
  test.beforeEach(async ({ worker }) => {
    await mockStacResource(worker, 'https://stacindex.org/api/catalogs', catalogs);
  });
  test('should load the data source selection successfully', async ({ page }) => {
    // Navigate to the data source selection (STAC Index already mocked in beforeEach)
    await page.goto(HOME_PATH);
    
    // Check if the page title is visible
    await expect(page.locator('header [role="banner"]')).toBeVisible();

    // Verify the page loads without errors
    await expect(page).toHaveTitle(/STAC Browser/);
    
    // confirm that the STAC index container is present and contains at least one entry
    await page.waitForSelector('.stac-index');
    const indexButtons = page.locator('.stac-index button');
    const count = await indexButtons.count();
    expect(count).toBeGreaterThan(10);
    
    // each entry should have a title and mention either API or Catalog
    await Promise.all(Array.from({ length: count }, (_, i) => {
      const btn = indexButtons.nth(i);
      return Promise.all([
        expect(btn.locator('strong')).toHaveCount(1),
        // the button text should include 'API' or 'Catalog' indicating badge
        expect(btn).toContainText(/API|Catalog/i)
      ]);
    }));
  });
  
  test('should navigate to catalog when valid URL is loaded', async ({ page, worker }) => {
    const catalogUrl = 'https://planetarycomputer.microsoft.com/api/stac/v1/';
    const mockCatalog = (new StaticCatalog({ url: catalogUrl }))
      .setMetadata({
        title: 'Microsoft Planetary Computer STAC API',
        description: 'Mock catalog for testing navigation.',
      });
    
    await mockCatalog.createServer(worker, { reset: false });
    
    await page.goto(HOME_PATH);
    
    const input = page.getByRole('textbox', { name: /please specify a stac catalog or api/i });
    const loadButton = page.getByRole('button', { name: /^load$/i });
    
    await input.fill(catalogUrl);
    await loadButton.click();
    
    // Wait for navigation and verify the catalog title appears as h1 heading
    const catalogTitle = page.getByRole('heading', { name: /microsoft planetary computer stac api/i });
    await expect(catalogTitle).toBeVisible();
    
    // Verify the page title changed
    await expect(page).toHaveTitle(/microsoft planetary computer stac api/i);
  });
  
  test('language switch persists across navigation', async ({ page }) => {
    await page.goto(HOME_PATH);
    const languageButton = page.getByRole('button', { name: /language/i });
    await languageButton.click();
    const spanish = page.getByText(/español/i);
    await spanish.click();
    // verify label changed (load button text in Spanish via translation key)
    await expect(page.getByRole('button', { name: /cargar|cargar/i })).toBeVisible();
    // navigate away and back
    await page.goto(HOME_PATH);
    await expect(page.getByRole('button', { name: /cargar|cargar/i })).toBeVisible();
  });
});
