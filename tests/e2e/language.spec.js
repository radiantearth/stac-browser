/**
* Data language tests.
*
* Verifies that STAC Browser opens the alternate version of a catalog that best
* matches the preferred languages (STAC language extension) and that the
* language chooser shows both languages if the UI and the data language differ.
* The negotiation itself is covered by tests/unit/language.test.js.
*/
import { test, expect } from './fixtures.js';
import { HOME_PATH, mockStacResource } from './helpers.js';
import fs from 'fs';
const catalogs = JSON.parse(fs.readFileSync(
  new URL('../fixtures/templates/catalogs.json', import.meta.url), 'utf-8'
));

const LANGUAGE_EXT = 'https://stac-extensions.github.io/language/v1.0.0/schema.json';
const DA_URL = 'https://lang.example/catalog.json';
const EN_URL = 'https://lang.example/en/catalog.json';
const DA_ONLY_URL = 'https://lang.example/da-only/catalog.json';
const DA_CHILD_URL = 'https://lang.example/child/catalog.json';
const EN_CHILD_URL = 'https://lang.example/en/child/catalog.json';

const danish = { code: 'da', name: 'Dansk', alternate: 'Danish' };
const english = { code: 'en', name: 'English' };

function createCatalog(url, title, language, alternates = [], links = []) {
  return {
    type: 'Catalog',
    stac_version: '1.1.0',
    stac_extensions: [LANGUAGE_EXT],
    id: 'language-test',
    title,
    description: `${title} description`,
    language,
    languages: alternates.map(a => a.language),
    links: [
      { rel: 'self', href: url, type: 'application/json' },
      { rel: 'root', href: url, type: 'application/json' },
      ...alternates.map(a => ({ rel: 'alternate', href: a.url, type: 'application/json', hreflang: a.language.code })),
      ...links
    ]
  };
}

const languageButton = page => page.getByRole('button', { name: /language|sprache|langue|言語/i });

test.beforeEach(async ({ worker }) => {
  await mockStacResource(worker, 'https://stacindex.org/api/catalogs', catalogs);
  const child = (href, title) => [{ rel: 'child', href, type: 'application/json', title }];
  await mockStacResource(worker, DA_URL, createCatalog(DA_URL, 'Testkatalog', danish, [{ url: EN_URL, language: english }], child(DA_CHILD_URL, 'Underkatalog')));
  await mockStacResource(worker, EN_URL, createCatalog(EN_URL, 'Test catalog', english, [{ url: DA_URL, language: danish }], child(EN_CHILD_URL, 'Subcatalog')));
  await mockStacResource(worker, DA_CHILD_URL, createCatalog(DA_CHILD_URL, 'Underkatalog', danish, [{ url: EN_CHILD_URL, language: english }]));
  await mockStacResource(worker, EN_CHILD_URL, createCatalog(EN_CHILD_URL, 'Subcatalog', english, [{ url: DA_CHILD_URL, language: danish }]));
  await mockStacResource(worker, DA_ONLY_URL, createCatalog(DA_ONLY_URL, 'Kun dansk', danish));
});

test.describe('Data language with an English browser', () => {
  test('redirects to the data in the UI language after selecting a catalog on the start page', async ({ page }) => {
    await page.goto(HOME_PATH);

    await page.getByRole('textbox', { name: /please specify a stac catalog or api/i }).fill(DA_URL);
    await page.getByRole('button', { name: /^load$/i }).click();

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });

  test('keeps a language chosen on the start page after selecting a catalog', async ({ page }) => {
    // see https://github.com/radiantearth/stac-browser/issues/683
    await page.goto(HOME_PATH);
    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: '日本語' }).click();
    await expect(languageButton(page)).toContainText('日本語');
    // Adding the language to the URL would cancel a navigation that starts earlier
    await expect(page).toHaveURL(/[?&]\.language=ja/);

    await page.locator('#url').fill(DA_URL);
    await page.keyboard.press('Enter');

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toContainText(/言語:\s*日本語 \+ English/);
  });

});

test.describe('Data language with a Danish browser', () => {
  test.use({ locale: 'da-DK' });

  test('switches the data to the UI language when choosing the current language', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();

    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: /^\s*English\s*$/ }).click();

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });
});

test.describe('Data language with a German browser', () => {
  test.use({ locale: 'de-DE' });

  test('switches the UI to the fallback language when choosing a language that is only available for the data', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    // The UI follows the language of the browser, the data falls back to English
    await expect(languageButton(page)).toContainText(/sprache:\s*deutsch \+ english/i);

    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: 'Dansk' }).click();

    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();
    await expect(languageButton(page)).toContainText(/language:\s*english \+ dansk/i);

    // The child is not cached yet, so it is loaded and negotiated again
    await page.getByRole('link', { name: 'Underkatalog' }).first().click();
    await expect(page.getByRole('heading', { name: 'Underkatalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/child\/catalog\.json/);
    await expect(languageButton(page)).toContainText(/language:\s*english \+ dansk/i);
  });

  test('restores a stored language that is only available for the data', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: 'Dansk' }).click();
    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();

    // Open the catalog again without the language in the URL
    await page.goto('/external/lang.example/en/catalog.json');

    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/catalog\.json/);
    await expect(languageButton(page)).toContainText(/language:\s*english \+ dansk/i);
  });
});
