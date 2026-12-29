// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import API from '../fixtures/instances/api.js';

// Regression tests for the apiCatalogPriority option, which chooses between static
// child links and the /collections endpoint on the pages and in the browse tree.
// Items are never affected by the option (#990).

const server = useMockServer();

const API_COLLECTION = 'https://stac.example/api/collections/api-collection';
const STATIC_CATALOG = 'https://stac.example/api/static-catalog';

function createApi() {
  const api = API.defaultApi();
  api.addCollection('api-collection');
  api.addStaticCatalog({ url: 'static-catalog' });
  return api;
}

async function show(api, entity, apiCatalogPriority = null) {
  await api.createServer(server);
  const { store } = createTestStore({ catalogUrl: api.root.getAbsoluteUrl(), apiCatalogPriority });
  await store.dispatch('load', { url: entity.getAbsoluteUrl(), show: true });
  return store;
}

// Static links only have an href, the API returns STAC entities
const urls = list => list.map(child => child.isSTAC ? child.getAbsoluteUrl() : child.getAbsoluteUrl?.() ?? child.href).sort();

describe.each([
  [null, [API_COLLECTION, STATIC_CATALOG]],
  ['collections', [API_COLLECTION]],
  ['childs', [STATIC_CATALOG]]
])('apiCatalogPriority %s', (priority, expected) => {
  test('on the page', async () => {
    const api = createApi();
    const store = await show(api, api.root, priority);
    expect(urls(store.getters.catalogs)).toEqual(expected);
  });

  test('in the tree', async () => {
    const api = createApi();
    const store = await show(api, api.root, priority);
    expect(urls(store.getters.getChildren(store.state.data, priority))).toEqual(expected);
  });
});

describe('items are not affected by apiCatalogPriority', () => {
  test('childs does not hide collection items in the tree (#990)', async () => {
    const api = createApi();
    const collection = api.addCollection('items-collection');
    api.root.addChildLink(collection);
    api.addItem(collection, 'item-1');
    const store = await show(api, collection, 'childs');
    expect(urls(store.getters.getChildren(store.state.data, 'childs'))).toEqual([`${collection.getAbsoluteUrl()}/items/item-1`]);
  });

  test('collections does not hide item links in the tree (#990)', async () => {
    const api = createApi();
    const collection = api.addCollection('linked-items');
    collection.addItem({ url: 'collections/linked-items/items/static-item' }).setMetadata({ id: 'static-item' });
    const store = await show(api, collection, 'collections');
    expect(urls(store.getters.getChildren(store.state.data, 'collections'))).toEqual([`${collection.getAbsoluteUrl()}/items/static-item`]);
  });

  test.each(['collections', 'childs'])('%s does not hide items on the collection page', async (priority) => {
    const api = createApi();
    const collection = api.addCollection('items-collection');
    api.addItem(collection, 'item-1');
    const store = await show(api, collection, priority);
    expect(urls(store.getters.items)).toEqual([`${collection.getAbsoluteUrl()}/items/item-1`]);
  });

  test('items linked and loaded from the API are deduplicated in the tree', async () => {
    const api = createApi();
    const collection = api.addCollection('dedup-collection');
    collection.addItemLink(api.addItem(collection, 'item-1'));
    const store = await show(api, collection);
    expect(urls(store.getters.getChildren(store.state.data))).toEqual([`${collection.getAbsoluteUrl()}/items/item-1`]);
  });
});
