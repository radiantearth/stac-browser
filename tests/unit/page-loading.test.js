// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import { mockStacResource } from '../helpers/msw.js';
import API from '../fixtures/instances/api.js';

// Loading the shown page, with navigations (resetPage) in the meantime

const ROOT_URL = 'https://stac.example/race/catalog.json';
const CHILD_URL = 'https://stac.example/race/slow/collection.json';

const server = useMockServer();

async function serveSlowChild() {
  await mockStacResource(server, ROOT_URL, {
    type: 'Catalog', stac_version: '1.0.0', id: 'race', title: 'Root Catalog', description: 'Root',
    links: [{ rel: 'self', href: ROOT_URL }, { rel: 'root', href: ROOT_URL }, { rel: 'child', href: CHILD_URL, title: 'Slow Child' }]
  });
  await mockStacResource(server, CHILD_URL, {
    type: 'Collection', stac_version: '1.0.0', id: 'slow', title: 'Slow Collection', description: 'Slow', license: 'CC0-1.0',
    extent: { spatial: { bbox: [[-1, -1, 1, 1]] }, temporal: { interval: [[null, null]] } },
    links: [{ rel: 'self', href: CHILD_URL }, { rel: 'root', href: ROOT_URL }, { rel: 'parent', href: ROOT_URL }]
  }, { delay: 200 });
}

// Navigates to the page, like the router does
function open(store, url) {
  store.commit('resetPage');
  return store.dispatch('load', { url, show: true });
}

test('a slow page does not replace the page navigated to in the meantime', async () => {
  await serveSlowChild();
  const { store } = createTestStore();
  await open(store, ROOT_URL);

  // Open the slow collection and go back before it has loaded
  const child = open(store, CHILD_URL);
  await open(store, ROOT_URL);
  await child;

  expect(store.state.data.getAbsoluteUrl()).toBe(ROOT_URL);
  // The collection is loaded for the list of children
  expect(store.getters.getStac(CHILD_URL).title).toBe('Slow Collection');
});

test('a slow page that is opened again while it is loading is shown', async () => {
  await serveSlowChild();
  const { store } = createTestStore();
  await open(store, ROOT_URL);

  // Open the slow collection, go back and open it again while the first request is pending
  const child = open(store, CHILD_URL);
  await open(store, ROOT_URL);
  await open(store, CHILD_URL);
  await child;

  expect(store.state.data.getAbsoluteUrl()).toBe(CHILD_URL);
});

test('the collection list of an API is restored when returning to the page', async () => {
  const api = API.defaultApi();
  api.addCollection('my-collection');
  await api.createServer(server);
  const collectionsUrl = api.collections.getAbsoluteUrl();
  const requests = [];
  server.events.on('request:start', ({ request }) => {
    if (request.url.startsWith(collectionsUrl)) {
      requests.push(request.url);
    }
  });
  const { store } = createTestStore({ catalogUrl: api.root.getAbsoluteUrl() });
  await open(store, api.root.getAbsoluteUrl());
  expect(store.state.apiCollections.map(c => c.id)).toEqual(['my-collection']);

  // Visit another page, which replaces the shown list but keeps the loaded children, and return
  store.commit('resetPage');
  store.commit('resetApiCollections');
  expect(store.state.apiCollections).toEqual([]);
  await open(store, api.root.getAbsoluteUrl());

  expect(store.state.apiCollections.map(c => c.id)).toEqual(['my-collection']);
  expect(requests).toHaveLength(1);
});
