/**
* Data language tests.
*
* Verifies that STAC Browser opens the alternate version of a catalog that best
* matches the preferred languages (STAC language extension) and that the
* language chooser shows both languages if the UI and the data language differ.
*/
import { test, expect } from './fixtures.js';
import { HOME_PATH, mockStacResource, recordRequestHeaders } from './helpers.js';
import fs from 'fs';
const catalogs = JSON.parse(fs.readFileSync(
  new URL('../fixtures/templates/catalogs.json', import.meta.url), 'utf-8'
));

const LANGUAGE_EXT = 'https://stac-extensions.github.io/language/v1.0.0/schema.json';
const NL_URL = 'https://lang.example/catalog.json';
const EN_URL = 'https://lang.example/en/catalog.json';
const NL_ONLY_URL = 'https://lang.example/nl-only/catalog.json';
const NL_CHILD_URL = 'https://lang.example/child/catalog.json';
const EN_CHILD_URL = 'https://lang.example/en/child/catalog.json';

const dutch = { code: 'nl', name: 'Nederlands', alternate: 'Dutch' };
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

const languageButton = page => page.getByRole('button', { name: /language|sprache/i });
const checkedLanguages = page => page.locator('.dropdown-menu.show .lang-item .dropdown-item > svg:first-child:not(.hide)');

test.beforeEach(async ({ worker }) => {
  await mockStacResource(worker, 'https://stacindex.org/api/catalogs', catalogs);
  const child = (href, title) => [{ rel: 'child', href, type: 'application/json', title }];
  await mockStacResource(worker, NL_URL, createCatalog(NL_URL, 'Testcatalogus', dutch, [{ url: EN_URL, language: english }], child(NL_CHILD_URL, 'Subcatalogus')));
  await mockStacResource(worker, EN_URL, createCatalog(EN_URL, 'Test catalog', english, [{ url: NL_URL, language: dutch }], child(EN_CHILD_URL, 'Subcatalog')));
  await mockStacResource(worker, NL_CHILD_URL, createCatalog(NL_CHILD_URL, 'Subcatalogus', dutch, [{ url: EN_CHILD_URL, language: english }]));
  await mockStacResource(worker, EN_CHILD_URL, createCatalog(EN_CHILD_URL, 'Subcatalog', english, [{ url: NL_CHILD_URL, language: dutch }]));
  await mockStacResource(worker, NL_ONLY_URL, createCatalog(NL_ONLY_URL, 'Alleen Nederlands', dutch));
});

test.describe('Data language with an English browser', () => {
  test('redirects to the data in the UI language after selecting a catalog on the start page', async ({ page }) => {
    await page.goto(HOME_PATH);

    await page.getByRole('textbox', { name: /please specify a stac catalog or api/i }).fill(NL_URL);
    await page.getByRole('button', { name: /^load$/i }).click();

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });

  test('redirects to the data in the UI language when opening a catalog directly', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
  });

  test('marks the selected language if the UI and the data language match', async ({ page }) => {
    await page.goto('/external/lang.example/en/catalog.json');
    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();

    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
    await languageButton(page).click();
    await expect(checkedLanguages(page)).toHaveCount(1);
    await expect(checkedLanguages(page).locator('xpath=..')).toContainText('English');
  });

  test('shows only the UI language if the data is not available in other languages', async ({ page }) => {
    await page.goto('/external/lang.example/nl-only/catalog.json');
    await expect(page.getByRole('heading', { name: 'Alleen Nederlands' })).toBeVisible();

    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });
});

test.describe('Data language with a Dutch browser', () => {
  test.use({ locale: 'nl-NL' });

  test('keeps the data in the browser language and shows both languages', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testcatalogus' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/catalog\.json/);

    await expect(languageButton(page)).toContainText(/language:\s*english \+ nederlands/i);
    await languageButton(page).click();
    await expect(page.locator('.dropdown-menu.show')).toBeVisible();
    await expect(checkedLanguages(page)).toHaveCount(0);
  });

  test('switches the data to the UI language when choosing the current language', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testcatalogus' })).toBeVisible();

    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: /^\s*English\s*$/ }).click();

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });

  test('prefers the browser languages over the detected UI language in requests', async ({ page, worker }) => {
    const requests = await recordRequestHeaders(worker, NL_URL);
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testcatalogus' })).toBeVisible();

    expect(requests[0]['accept-language']).toMatch(/^nl-NL,en;q=0\.9,\*;q=0\.1$/);
  });
});

test.describe('Data language with a German browser', () => {
  test.use({ locale: 'de-DE' });

  test('falls back to English data if German is not available', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toContainText(/sprache:\s*deutsch \+ english/i);
  });

  test('switches the UI to the fallback language when choosing a language that is only available for the data', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();

    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: 'Nederlands' }).click();

    await expect(page.getByRole('heading', { name: 'Testcatalogus' })).toBeVisible();
    await expect(languageButton(page)).toContainText(/language:\s*english \+ nederlands/i);

    // The child is not cached yet, so it is loaded and negotiated again
    await page.getByRole('link', { name: 'Subcatalogus' }).first().click();
    await expect(page.getByRole('heading', { name: 'Subcatalogus' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/child\/catalog\.json/);
    await expect(languageButton(page)).toContainText(/language:\s*english \+ nederlands/i);
  });

  test('restores a stored language that is only available for the data', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: 'Nederlands' }).click();
    await expect(page.getByRole('heading', { name: 'Testcatalogus' })).toBeVisible();

    // Open the catalog again without the language in the URL
    await page.goto('/external/lang.example/en/catalog.json');

    await expect(page.getByRole('heading', { name: 'Testcatalogus' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/catalog\.json/);
    await expect(languageButton(page)).toContainText(/language:\s*english \+ nederlands/i);
  });
});
