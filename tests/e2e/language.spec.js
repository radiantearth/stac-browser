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
const DA_URL = 'https://lang.example/catalog.json';
const EN_URL = 'https://lang.example/en/catalog.json';
const DA_ONLY_URL = 'https://lang.example/da-only/catalog.json';
const DA_CHILD_URL = 'https://lang.example/child/catalog.json';
const EN_CHILD_URL = 'https://lang.example/en/child/catalog.json';

const danish = { code: 'da', name: 'Dansk', alternate: 'Danish' };
const english = { code: 'en', name: 'English' };
const filipino = { code: 'fil-PH', name: 'Filipino' };
const finnish = { code: 'fi', name: 'Suomi' };
const belgianFrench = { code: 'fr-BE', name: 'Français (Belgique)' };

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
const checkedLanguages = page => page.locator('.dropdown-menu.show .lang-item .dropdown-item > svg:first-child:not(.hide)');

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

  test('shows only the UI language if the data is not available in other languages', async ({ page }) => {
    await page.goto('/external/lang.example/da-only/catalog.json');
    await expect(page.getByRole('heading', { name: 'Kun dansk' })).toBeVisible();

    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });
});

test.describe('Data language with a Danish browser', () => {
  test.use({ locale: 'da-DK' });

  test('keeps the data in the browser language and shows both languages', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/catalog\.json/);

    await expect(languageButton(page)).toContainText(/language:\s*english \+ dansk/i);
    await languageButton(page).click();
    await expect(page.locator('.dropdown-menu.show')).toBeVisible();
    await expect(checkedLanguages(page)).toHaveCount(0);
  });

  test('switches the data to the UI language when choosing the current language', async ({ page }) => {
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();

    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: /^\s*English\s*$/ }).click();

    await expect(page.getByRole('heading', { name: 'Test catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/en\/catalog\.json/);
    await expect(languageButton(page)).toHaveText(/^\s*language:\s*english\s*$/i);
  });

  test('prefers the browser languages over the detected UI language in requests', async ({ page, worker }) => {
    const requests = await recordRequestHeaders(worker, DA_URL);
    await page.goto('/external/lang.example/catalog.json');
    await expect(page.getByRole('heading', { name: 'Testkatalog' })).toBeVisible();

    expect(requests[0]['accept-language']).toMatch(/^da-DK,en;q=0\.9,\*;q=0\.1$/);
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

  test('keeps the whole language code of a chosen language when negotiating other catalogs', async ({ page, worker }) => {
    const daUrl = 'https://lang.example/fil-source/catalog.json';
    const filUrl = 'https://lang.example/fil-source/fil/catalog.json';
    const enUrl = 'https://lang.example/fi-en/catalog.json';
    const fiUrl = 'https://lang.example/fi-en/fi/catalog.json';
    await mockStacResource(worker, daUrl, createCatalog(daUrl, 'Filippinsk kilde', danish, [{ url: filUrl, language: filipino }]));
    await mockStacResource(worker, filUrl, createCatalog(filUrl, 'Pinagmulan', filipino, [{ url: daUrl, language: danish }]));
    await mockStacResource(worker, enUrl, createCatalog(enUrl, 'English catalog', english, [{ url: fiUrl, language: finnish }]));
    await mockStacResource(worker, fiUrl, createCatalog(fiUrl, 'Suomalainen katalogi', finnish, [{ url: enUrl, language: english }]));

    await page.goto('/external/lang.example/fil-source/catalog.json');
    await expect(page.getByRole('heading', { name: 'Filippinsk kilde' })).toBeVisible();
    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: 'Filipino' }).click();
    await expect(page.getByRole('heading', { name: 'Pinagmulan' })).toBeVisible();

    // fil must not be shortened to fi (Finnish)
    await page.goto('/external/lang.example/fi-en/catalog.json');
    await expect(page.getByRole('heading', { name: 'English catalog' })).toBeVisible();
    await expect(page).toHaveURL(/\/external\/lang\.example\/fi-en\/catalog\.json/);
  });

  test('switches the UI to the matching language when choosing a regional variant of it', async ({ page, worker }) => {
    const daUrl = 'https://lang.example/be/catalog.json';
    const frUrl = 'https://lang.example/be/fr/catalog.json';
    await mockStacResource(worker, daUrl, createCatalog(daUrl, 'Belgisk katalog', danish, [{ url: frUrl, language: belgianFrench }]));
    await mockStacResource(worker, frUrl, createCatalog(frUrl, 'Catalogue belge', belgianFrench, [{ url: daUrl, language: danish }]));

    await page.goto('/external/lang.example/be/catalog.json');
    await expect(page.getByRole('heading', { name: 'Belgisk katalog' })).toBeVisible();
    await languageButton(page).click();
    await page.locator('.dropdown-menu.show .lang-item').filter({ hasText: 'Belgique' }).click();

    await expect(page.getByRole('heading', { name: 'Catalogue belge' })).toBeVisible();
    await expect(languageButton(page)).toHaveText(/^\s*langue:\s*français\s*$/i);
  });
});
