/**
* The error alert for a page that can't be loaded. The messages for the
* HTTP status codes are covered by tests/unit/error-handling.test.js.
*/
import { test, expect } from './fixtures.js';
import { mockStacError, waitForBrowserReady } from './helpers.js';

const MISSING_URL = 'https://example.com/does-not-exist';
const MISSING_PATH = '/external/example.com/does-not-exist';

test.describe('Error handling', () => {
  
  test('404 response shows "not found" error alert with URL', async ({ page, worker }) => {
    await mockStacError(worker, MISSING_URL, 404, 'Not Found');
    await page.goto(MISSING_PATH);
    await waitForBrowserReady(page);
    
    // ErrorAlert should be visible (danger variant)
    const alert = page.locator('.alert-danger');
    await expect(alert).toBeVisible();
    
    // Should mention that the resource does not exist
    await expect(alert).toContainText(/does not exist/i);
    
    // Should display the request URL
    await expect(alert.locator('.url code')).toContainText(MISSING_URL);
  });
});
