// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { createTestStore, useMockServer } from './app.js';
import { hasBasicAuth, hasHeader, hasQuery, mockImage, recordRequestHeaders, requireAuth } from '../helpers/msw.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { acquire, release } from '../../src/io/media.js';

// The global authConfig: a request that fails with 401 asks the user to log in
// and is retried with the credentials applied as header or query parameter

const ROOT_URL = 'https://stac.example/catalog.json';
const API_KEY_HEADER = { type: 'apiKey', in: 'header', name: 'X-API-Key' };

const server = useMockServer();

async function setup(authConfig, config = {}) {
  const { store, router } = createTestStore({ catalogUrl: ROOT_URL, authConfig, ...config });
  await store.dispatch('auth/updateMethod', authConfig);
  return { store, router };
}

// Loads the URL, which asks for a login, and logs in with the credentials as the login form does
async function loadWithLogin(store, url, credentials) {
  const loading = store.dispatch('load', { url, show: true });
  await vi.waitFor(() => expect(store.getters['auth/showLogin']).toBe(true));
  await store.dispatch('auth/finalizeLogin', credentials);
  await loading;
}

function recordRequests(url) {
  const requests = [];
  server.events.on('request:start', ({ request }) => {
    if (request.url.startsWith(url)) {
      requests.push(request.url);
    }
  });
  return requests;
}

describe('Global authConfig', () => {
  test('apiKey in header: 401 asks for a login, the retry succeeds with the header', async () => {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    await catalog.createServer(server);
    await requireAuth(server, ROOT_URL, hasHeader('x-api-key', 'secret'));
    const { store } = await setup(API_KEY_HEADER);

    await loadWithLogin(store, ROOT_URL, 'secret');
    expect(store.getters['auth/isLoggedIn']).toBe(true);
    expect(store.state.data.getAbsoluteUrl()).toBe(ROOT_URL);
  });

  test('apiKey in query: the retry succeeds with the query parameter', async () => {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    await catalog.createServer(server);
    await requireAuth(server, ROOT_URL, hasQuery('API_KEY', 'secret'));
    const requests = recordRequests(ROOT_URL);
    const { store } = await setup({ type: 'apiKey', in: 'query', name: 'API_KEY' });

    await loadWithLogin(store, ROOT_URL, 'secret');
    expect(requests).toEqual([ROOT_URL, `${ROOT_URL}?API_KEY=secret`]);
    expect(store.state.data.getAbsoluteUrl()).toBe(ROOT_URL);
  });

  test('http basic: the retry succeeds with the Authorization header', async () => {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    await catalog.createServer(server);
    await requireAuth(server, ROOT_URL, hasBasicAuth('jane', 'doe'));
    const { store } = await setup({ type: 'http', scheme: 'basic' });

    // The login form joins user and password
    await loadWithLogin(store, ROOT_URL, 'jane:doe');
    expect(store.state.data.getAbsoluteUrl()).toBe(ROOT_URL);
  });

  test('credentials are not sent to external domains', async () => {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const external = catalog.addCatalog({ url: 'https://other.example/catalog.json' });
    await catalog.createServer(server);
    await requireAuth(server, ROOT_URL, hasHeader('x-api-key', 'secret'));
    const externalRequests = await recordRequestHeaders(server, external.getAbsoluteUrl());
    const { store } = await setup(API_KEY_HEADER);

    await loadWithLogin(store, ROOT_URL, 'secret');
    await store.dispatch('load', { url: external.getAbsoluteUrl(), show: true });
    expect(externalRequests).toHaveLength(1);
    expect(externalRequests[0]['x-api-key']).toBeUndefined();
  });

  test('cancelling the login fails the request', async () => {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    await catalog.createServer(server);
    await requireAuth(server, ROOT_URL, hasHeader('x-api-key', 'secret'));
    const { store } = await setup(API_KEY_HEADER);

    const loading = store.dispatch('load', { url: ROOT_URL, show: true });
    await vi.waitFor(() => expect(store.getters['auth/showLogin']).toBe(true));
    await store.dispatch('auth/abortLogin');
    await loading;
    expect(store.getters['auth/showLogin']).toBe(false);
    expect(store.state.database[ROOT_URL]).toBeInstanceOf(Error);
    expect(store.state.data).toBeNull();
  });
});

describe('Authenticated media', () => {
  const ITEM_URL = 'https://stac.example/item.json';
  const THUMB_URL = 'https://stac.example/thumb.png';

  async function loggedIn() {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    catalog.addItem({ url: ITEM_URL });
    await catalog.createServer(server);
    await requireAuth(server, ROOT_URL, hasHeader('x-api-key', 'secret'));
    const { store } = await setup(API_KEY_HEADER);
    await loadWithLogin(store, ROOT_URL, 'secret');
    return store;
  }

  test('SVG images are loaded with the auth header as data URLs', async () => {
    const store = await loggedIn();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
    server.use(http.get(THUMB_URL, ({ request }) => hasHeader('x-api-key', 'secret')(request)
      ? new HttpResponse(svg, { headers: { 'Content-Type': 'image/svg+xml' } })
      : new HttpResponse(null, { status: 401 })));

    // A data URL has an opaque origin, unlike an object URL
    expect(await acquire(store, THUMB_URL)).toBe(`data:image/svg+xml;base64,${btoa(svg)}`);
    release(store, THUMB_URL);
  });

  test('a 401 for an image does not ask for a login', async () => {
    const store = await loggedIn();
    // The image always fails, even with credentials
    const requests = await mockImage(server, THUMB_URL, () => false);
    await store.dispatch('auth/updateCredentials', null);

    await expect(acquire(store, THUMB_URL)).rejects.toThrow();
    expect(requests).toHaveLength(1);
    expect(store.getters['auth/showLogin']).toBe(false);
  });
});
