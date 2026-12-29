// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import Favorite from '../../src/actions/stac/Favorite.js';
import Favorites from '../../src/views/Favorites.vue';
import getRoutes from '../../src/router/index.js';
import { saveBlob } from '../../src/io/download.js';

vi.mock('../../src/io/download.js', () => ({ saveBlob: vi.fn() }));

// The messages aren't loaded, so i18n returns the keys

const CATALOG_URL = 'https://stac.example/catalog.json';
const COLLECTION_URL = 'https://stac.example/collection.json';
const COLLECTION = { href: COLLECTION_URL, title: 'Example Collection', type: 'Collection' };

const server = useMockServer();

async function showCollection(config = {}) {
  const catalog = new StaticCatalog({ url: CATALOG_URL });
  const collection = catalog.addCollection({ url: COLLECTION_URL }).setMetadata({ title: 'Example Collection' });
  collection.addItem({ url: 'https://stac.example/item.json' }).setMetadata({ title: 'Example Item' });
  await catalog.createServer(server);
  const { store } = createTestStore({ catalogUrl: CATALOG_URL, ...config });
  await store.dispatch('load', { url: COLLECTION_URL, show: true });
  return store;
}

// Calls the export of the Favorites page and returns what is saved
function exportAs(favorites, format) {
  saveBlob.mockClear();
  Favorites.methods.exportFavorites.call({ favorites, $t: key => key }, format);
  const [content, filename, mimeType] = saveBlob.mock.calls[0];
  return { content, filename, mimeType };
}

// Imports the file like the file input of the Favorites page and returns the number of imported favorites
async function importFile(store, content, name = 'favorites.json') {
  const page = { $store: store, $t: key => key, importError: null, importedCount: null };
  const event = { target: { files: [new File([content], name)], value: name } };
  await Favorites.methods.importFavorites.call(page, event);
  expect(page.importError).toBeNull();
  // Reset so that selecting the same file again triggers the change event
  expect(event.target.value).toBe('');
  return page.importedCount;
}

beforeEach(() => {
  localStorage.clear();
});

describe('Favorites', () => {
  test('toggling adds and removes favorites and stores them locally', async () => {
    const store = await showCollection();
    await store.dispatch('favorites/toggle', store.state.data);
    expect(store.state.favorites.favorites).toEqual([COLLECTION]);
    expect(store.getters['favorites/isFavorite'](store.state.data)).toBe(true);
    expect(localStorage.getItem('favorites')).toBe('\n\r' + JSON.stringify([COLLECTION]));

    await store.dispatch('favorites/toggle', store.state.data);
    expect(store.state.favorites.favorites).toEqual([]);
    expect(localStorage.getItem('favorites')).toBe('\n\r[]');
  });

  test('the toggle button switches between adding and removing', async () => {
    const store = await showCollection();
    const action = new Favorite(store.state.data, { $store: store, $route: { name: 'browse' }, compact: false }, 'Favorite');
    expect(action.show).toBe(true);
    expect(action.title).toBe('favorites.add');
    await action.onClick();
    expect(action.title).toBe('favorites.remove');
    await action.onClick();
    expect(action.title).toBe('favorites.add');
  });

  test('export and import as JSON', async () => {
    const store = await showCollection();
    const { content, filename, mimeType } = exportAs([COLLECTION], 'json');
    expect(filename).toBe('stac-browser-favorites.json');
    expect(mimeType).toBe('application/json');
    expect(JSON.parse(content)).toEqual([COLLECTION]);

    expect(await importFile(store, content)).toBe(1);
    expect(store.state.favorites.favorites).toEqual([COLLECTION]);
    // Importing the same file again does not add duplicates
    expect(await importFile(store, content)).toBe(0);
    expect(store.state.favorites.favorites).toEqual([COLLECTION]);
  });

  test('export and import as CSV', async () => {
    const store = await showCollection();
    const { content, filename, mimeType } = exportAs([COLLECTION], 'csv');
    expect(filename).toBe('stac-browser-favorites.csv');
    expect(mimeType).toBe('text/csv');
    expect(content).toBe(`href,title,type\r\n${COLLECTION_URL},Example Collection,Collection`);

    expect(await importFile(store, content)).toBe(1);
    expect(store.state.favorites.favorites).toEqual([COLLECTION]);
  });

  test('export and import as CSV for Excel', async () => {
    const store = await showCollection();
    const special = { href: 'https://stac.example/special.json', title: 'Special; Title with "quotes"', type: 'Collection' };
    const { content, filename } = exportAs([special], 'excel');
    expect(filename).toBe('stac-browser-favorites.csv');
    // Starts with a BOM and escapes the ; separator through quoting
    expect(content.charCodeAt(0)).toBe(0xFEFF);
    expect(content.slice(1)).toBe(`href;title;type\r\n${special.href};"Special; Title with ""quotes""";Collection`);

    expect(await importFile(store, content)).toBe(1);
    expect(store.state.favorites.favorites).toEqual([special]);
  });

  test('importing does not create duplicates', async () => {
    const store = await showCollection();
    await store.dispatch('favorites/toggle', store.state.data);
    const added = { href: 'https://stac.example/new.json', title: 'New Collection', type: 'Collection' };
    // An existing favorite and the same new entry twice
    expect(await store.dispatch('favorites/import', [COLLECTION, added, added])).toBe(1);
    expect(store.state.favorites.favorites).toEqual([COLLECTION, added]);
  });

  test('export and import as STAC Catalog', async () => {
    const store = await showCollection();
    const { content, filename } = exportAs([COLLECTION], 'stac');
    expect(filename).toBe('catalog.json');
    const exported = JSON.parse(content);
    expect(exported.type).toBe('Catalog');
    expect(exported.stac_version).toBe('1.1.0');
    expect(exported.links).toEqual([{
      rel: 'child',
      href: COLLECTION_URL,
      type: 'application/json',
      stac_type: 'Collection',
      title: 'Example Collection'
    }]);

    // The type survives the round trip through stac_type
    expect(await importFile(store, content)).toBe(1);
    expect(store.state.favorites.favorites).toEqual([COLLECTION]);
  });

  test('importing an invalid file shows an error', async () => {
    const store = await showCollection();
    const page = { $store: store, $t: key => key, importError: null, importedCount: null };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const event = { target: { files: [new File(['not json'], 'invalid.json')], value: 'invalid.json' } };
    await Favorites.methods.importFavorites.call(page, event);
    expect(page.importError).toBe('favorites.importInvalid');
    expect(page.importedCount).toBeNull();
  });
});

describe('Favorites page', () => {
  test('favorites are sorted by title', () => {
    const another = { href: 'https://stac.example/another.json', title: 'Another Collection', type: 'Collection' };
    const sorted = Favorites.computed.sortedFavorites.call({ visibleFavorites: [COLLECTION, another], uiLanguage: 'en' });
    expect(sorted).toEqual([another, COLLECTION]);
  });

  test('external favorites are hidden when external access is not allowed', async () => {
    const store = await showCollection({ allowExternalAccess: false });
    const external = { href: 'https://other.example/external.json', title: 'External Collection', type: 'Collection' };
    const visible = Favorites.computed.visibleFavorites.call({
      allowExternalAccess: false,
      favorites: [COLLECTION, external],
      isExternalUrl: store.getters.isExternalUrl
    });
    expect(visible).toEqual([COLLECTION]);
  });

  test('favorites are not available when disabled in the config', async () => {
    const store = await showCollection({ showFavorites: false });
    const action = new Favorite(store.state.data, { $store: store, $route: { name: 'browse' }, compact: false }, 'Favorite');
    expect(action.enabled).toBe(false);
    expect(action.show).toBe(false);
    expect(getRoutes({ showFavorites: false }).map(route => route.name)).not.toContain('favorites');
  });
});
