// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import { mockStacResource, recordRequestHeaders } from '../helpers/msw.js';

// Negotiation of the data language (STAC language extension) and the UI language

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

const path = url => url.replace('https://', '/external/');

function createCatalog(url, language, alternates = []) {
  return {
    type: 'Catalog',
    stac_version: '1.1.0',
    stac_extensions: [LANGUAGE_EXT],
    id: 'language-test',
    description: 'Test',
    language,
    languages: alternates.map(a => a.language),
    links: [
      { rel: 'self', href: url, type: 'application/json' },
      { rel: 'root', href: url, type: 'application/json' },
      ...alternates.map(a => ({ rel: 'alternate', href: a.url, type: 'application/json', hreflang: a.language.code }))
    ]
  };
}

const server = useMockServer();

const browserLanguages = navigator.languages;
function setBrowserLanguages(languages) {
  Object.defineProperty(navigator, 'languages', { value: languages, configurable: true });
}

beforeEach(async () => {
  await mockStacResource(server, DA_URL, createCatalog(DA_URL, danish, [{ url: EN_URL, language: english }]));
  await mockStacResource(server, EN_URL, createCatalog(EN_URL, english, [{ url: DA_URL, language: danish }]));
  await mockStacResource(server, DA_CHILD_URL, createCatalog(DA_CHILD_URL, danish, [{ url: EN_CHILD_URL, language: english }]));
  await mockStacResource(server, EN_CHILD_URL, createCatalog(EN_CHILD_URL, english, [{ url: DA_CHILD_URL, language: danish }]));
  await mockStacResource(server, DA_ONLY_URL, createCatalog(DA_ONLY_URL, danish));
});

afterEach(() => {
  setBrowserLanguages(browserLanguages);
});

// Opens the URL like a page and returns the browser path that the store redirects to, if any
async function open(store, router, url) {
  router.replace.mockClear();
  await store.dispatch('load', { url, show: true });
  return router.replace.mock.calls[0]?.[0] ?? null;
}

describe('with an English browser', () => {
  beforeEach(() => setBrowserLanguages(['en']));

  test('redirects to the data in the UI language', async () => {
    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    expect(await open(store, router, DA_URL)).toBe(path(EN_URL));
  });

  test('does not redirect if the data is not available in other languages', async () => {
    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    expect(await open(store, router, DA_ONLY_URL)).toBeNull();
  });
});

describe('with a Danish browser', () => {
  beforeEach(() => setBrowserLanguages(['da-DK']));

  test('keeps the data in the browser language', async () => {
    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    expect(await open(store, router, DA_URL)).toBeNull();
    expect(store.state.uiLanguage).toBe('en');
  });

  test('prefers the browser languages over the detected UI language in requests', async () => {
    const requests = await recordRequestHeaders(server, DA_URL);
    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    await open(store, router, DA_URL);
    expect(requests[0]['accept-language']).toBe('da-DK,en;q=0.9,*;q=0.1');
  });
});

describe('with a German browser', () => {
  beforeEach(() => setBrowserLanguages(['de-DE', 'de']));

  test('falls back to English data if German is not available', async () => {
    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    expect(await open(store, router, DA_URL)).toBe(path(EN_URL));
  });

  test('a language that is only available for the data keeps the UI in the fallback language', async () => {
    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    await open(store, router, EN_URL);
    await store.dispatch('switchLocale', { locale: 'da', userSelected: true });
    expect(store.state.locale).toBe('en');
    expect(store.state.selectedLanguage).toBe('da');
    // Other catalogs are negotiated with the chosen language
    expect(await open(store, router, EN_CHILD_URL)).toBe(path(DA_CHILD_URL));
  });

  test('keeps the whole language code of a chosen language when negotiating other catalogs', async () => {
    const daUrl = 'https://lang.example/fil-source/catalog.json';
    const filUrl = 'https://lang.example/fil-source/fil/catalog.json';
    const enUrl = 'https://lang.example/fi-en/catalog.json';
    const fiUrl = 'https://lang.example/fi-en/fi/catalog.json';
    await mockStacResource(server, daUrl, createCatalog(daUrl, danish, [{ url: filUrl, language: filipino }]));
    await mockStacResource(server, enUrl, createCatalog(enUrl, english, [{ url: fiUrl, language: finnish }]));

    const { store, router } = createTestStore({}, { path: path(DA_URL) });
    await open(store, router, daUrl);
    await store.dispatch('switchLocale', { locale: 'fil-PH', userSelected: true });
    // fil must not be shortened to fi (Finnish)
    expect(await open(store, router, enUrl)).toBeNull();
  });

  test('a regional variant of a supported language switches the UI to that language and the data to the variant', async () => {
    const daUrl = 'https://lang.example/be/catalog.json';
    const frUrl = 'https://lang.example/be/fr/catalog.json';
    await mockStacResource(server, daUrl, createCatalog(daUrl, danish, [{ url: frUrl, language: belgianFrench }]));

    const { store, router } = createTestStore({}, { path: path(daUrl) });
    expect(await open(store, router, daUrl)).toBeNull();
    await store.dispatch('switchLocale', { locale: 'fr-BE', userSelected: true });
    expect(store.state.locale).toBe('fr');
    expect(store.state.selectedLanguage).toBe('fr-BE');
    // The page switches to the alternate of the data language (StacBrowser.vue)
    expect(store.state.dataLanguage).toBe('fr-BE');
    expect(store.state.data.getLocaleLink(store.state.dataLanguage).href).toBe(frUrl);
  });
});
