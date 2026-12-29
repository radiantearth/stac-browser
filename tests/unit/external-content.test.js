// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import API from '../fixtures/instances/api.js';
import { TYPES } from '../../src/components/ApiCapabilitiesMixin.js';

// External content of instances with a configured catalogUrl

const MAIN_URL = 'https://main.example/catalog.json';
const MAIN_API_URL = 'https://main.example/api/';

const server = useMockServer();

async function serve(main, external) {
  await main.createServer(server);
  await external.createServer(server, { reset: false });
}

test('pages of external sources are external content', async () => {
  const catalog = new StaticCatalog({ url: MAIN_URL });
  const product = catalog.addCollection({ url: 'products/my-product/collection.json' });
  const apiA = API.defaultApi({ url: 'https://external-a.example/api/' });
  const collectionA = apiA.addCollection('collection-a');
  await serve(catalog, apiA);
  const { store } = createTestStore({ catalogUrl: MAIN_URL });

  await store.dispatch('load', { url: product.getAbsoluteUrl(), show: true });
  expect(store.getters.isExternalContext).toBe(false);

  await store.dispatch('load', { url: collectionA.getAbsoluteUrl(), show: true });
  expect(store.getters.isExternalContext).toBe(true);
});

test('the conformance classes of the catalog do not apply to external content', async () => {
  // Only the configured catalog advertises sorting for item lists
  const main = API.defaultApi({ url: MAIN_API_URL });
  main.root.addConformsTo('https://api.stacspec.org/v1.0.0/ogcapi-features#sort');
  const mainCollection = main.addCollection('main-collection');
  const apiA = API.defaultApi({ url: 'https://external-a.example/api/' });
  const collectionA = apiA.addCollection('collection-a');
  await serve(main, apiA);
  const { store } = createTestStore({ catalogUrl: MAIN_API_URL });

  await store.dispatch('load', { url: mainCollection.getAbsoluteUrl(), show: true });
  expect(store.getters.supportsConformance(TYPES.Items.Sort, store.state.data)).toBe(true);
  expect(store.getters.supportsConformance(TYPES.Items.BasicFilters, store.state.data)).toBe(true);

  // The external API may not support the corresponding query parameters
  await store.dispatch('load', { url: collectionA.getAbsoluteUrl(), show: true });
  expect(store.getters.supportsConformance(TYPES.Items.Sort, store.state.data)).toBe(false);
  expect(store.getters.supportsConformance(TYPES.Items.BasicFilters, store.state.data)).toBe(false);
});

test('the search of external content is the search of the configured catalog', async () => {
  const main = API.defaultApi({ url: MAIN_API_URL });
  main.addCollection('main-collection');
  const apiA = API.defaultApi({ url: 'https://external-a.example/api/' });
  apiA.addCollection('collection-a');
  await serve(main, apiA);
  const { store } = createTestStore({ catalogUrl: MAIN_API_URL });

  await store.dispatch('load', { url: MAIN_API_URL, show: true });
  await store.dispatch('load', { url: apiA.root.getAbsoluteUrl(), show: true });
  expect(store.getters.searchBrowserLink).toBe('/search');
});
