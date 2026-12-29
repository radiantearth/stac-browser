/**
* Validation tests.
*
* Verifies that the validation result in the source panel leads to the
* validation report. STAC Browser validates in the browser against the JSON
* schemas, which are mocked via MSW so that the tests work offline.
* The result in the source panel is covered by tests/unit/validation.test.js.
*/
import { http, HttpResponse } from 'msw';
import { test, expect } from './fixtures.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { waitForBrowserReady, openSourcePanel } from './helpers.js';

test.describe('Validation - catalog', () => {
  let catalog;
  
  test.beforeEach(() => {
    catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' })
      .setMetadata({ title: 'Test Catalog' });
  });
  
  test('valid catalog shows passed validation result', async ({ page, worker }) => {
    await catalog.createServer(worker);
    await worker.use(
      http.get('https://schemas.stacspec.org/*', () => HttpResponse.json({ type: 'object' })),
      http.get('https://stac-extensions.github.io/*', () => HttpResponse.json({ type: 'object' }))
    );
    await page.goto(catalog.root.getBrowserPath());
    await waitForBrowserReady(page);
    
    const SourcePanel = await openSourcePanel(page);
    
    const validationBtn = SourcePanel.locator('.stac-valid .btn-success');
    await expect(validationBtn).toBeVisible();
    await expect(validationBtn).toContainText('yes', { ignoreCase: true });
    
    await validationBtn.click();
    await waitForBrowserReady(page);
    
    await expect(page.getByRole('heading', { name: /validation report/i })).toBeVisible();
    
    const resultRow = page.locator('main').getByText('Result').locator('..');
    await expect(resultRow.getByText(/Valid/i)).toBeVisible();
    
    const cards = page.locator('.results .card');
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);
  });
});
