/**
 * Favorites tests.
 *
 * Verifies marking collections and items as favorites via the toggle button,
 * the Favorites page (listing, removal, local-only notice) and persistence in
 * local storage. Export, import and the store are covered by
 * tests/unit/favorites.test.js.
 */
import { test, expect } from './fixtures.js';
import { waitForBrowserReady } from './helpers.js';
import StaticCatalog from '../fixtures/instances/static.js';

function createStaticCatalog() {
  const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
  catalog.setMetadata({ title: 'Example Catalog' });
  const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' })
    .setMetadata({ title: 'Example Collection' });
  const item = collection.addItem({ url: 'https://stac.example/item.json' })
    .setMetadata({ title: 'Example Item' });
  return { catalog, collection, item };
}

// The favorite toggle action in the header of a catalog, collection or item.
// Labelled "Favorite"; the add/remove state is in its title attribute.
const favoriteToggle = page => page.locator('header').getByRole('button', { name: 'Favorite', exact: true });
// The Favorites page button in the header (exact, so it doesn't match the toggle)
const favoritesNav = page => page.locator('header').getByRole('button', { name: 'Favorites', exact: true });

test.describe('Favorites', () => {
  test('add and remove favorites, list them on the Favorites page', async ({ page, worker }) => {
    const { catalog, collection, item } = createStaticCatalog();
    await catalog.createServer(worker);

    // Favorite the collection
    await page.goto(collection.getBrowserPath());
    await waitForBrowserReady(page);
    const toggle = favoriteToggle(page);
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('title', 'Add to favorites');
    await toggle.click();
    await expect(toggle).toHaveAttribute('title', 'Remove from favorites');

    // Favorite the item
    await page.goto(item.getBrowserPath());
    await waitForBrowserReady(page);
    await favoriteToggle(page).click();
    await expect(favoriteToggle(page)).toHaveAttribute('title', 'Remove from favorites');

    // Open the Favorites page from the header
    await favoritesNav(page).click();
    await expect(page.getByText(/favorites are stored only locally/i)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Example Collection' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Example Item' })).toBeVisible();

    // Favorites persist across a page reload (stored in local storage)
    await page.reload();
    await expect(page.getByRole('link', { name: 'Example Collection' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Example Item' })).toBeVisible();

    // Remove both favorites from the Favorites page
    const removeButtons = page.getByRole('button', { name: /remove from favorites/i });
    await expect(removeButtons).toHaveCount(2);
    await removeButtons.first().click();
    await expect(removeButtons).toHaveCount(1);
    await removeButtons.first().click();
    await expect(page.getByText(/no favorites have been added yet/i)).toBeVisible();
  });
});
