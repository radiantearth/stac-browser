// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import { mockOptions } from '../helpers/msw.js';
import API from '../fixtures/instances/api.js';

// Which management actions (the "Manage" menu) are available, depending on the
// transaction conformance classes, the form links, the config and the OPTIONS preflight

const EDIT_FORM_URL = 'https://editor.example/edit';
const CREATE_FORM_URL = 'https://editor.example/create';

// Relaxes the defaults (login and preflight required), as enableTransactions() in the e2e tests
const ENABLED = { transactions: 'auto', transactionsRequireLogin: false, transactionsRequirePreflight: false };
const PREFLIGHT = { ...ENABLED, transactionsRequirePreflight: true };

const server = useMockServer();

function createItemApi() {
  const api = API.minimalApi().addItemTransactionsExtension();
  const collection = api.addCollection('collection');
  const [item] = api.addManyItems(collection, 1);
  return { api, collection, item };
}

// The OPTIONS responses are registered after the fixture, which resets the handlers
async function show(api, entity, config = ENABLED, options = {}) {
  await api.createServer(server);
  await Promise.all(Object.entries(options).map(([url, methods]) => mockOptions(server, url, methods)));
  const { store } = createTestStore({ catalogUrl: api.root.getAbsoluteUrl(), ...config });
  await store.dispatch('load', { url: entity.getAbsoluteUrl(), show: true });
  return store;
}

// The preflight is started by the load, but not awaited
const waitForPermissions = (store, url) => vi.waitFor(() => {
  expect(Array.isArray(store.state.manager.permissions[url])).toBe(true);
});

const manager = (store, name) => store.getters[`manager/${name}`];

function recordOptionsRequests(url) {
  const requests = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'OPTIONS' && request.url.startsWith(url)) {
      requests.push(request.url);
    }
  });
  return requests;
}

describe('Management - capability gating', () => {
  test('no management without transaction conformance', async () => {
    const api = API.minimalApi();
    const [item] = api.addManyItems(api.addCollection('collection'), 1);
    const store = await show(api, item);
    expect(manager(store, 'canManage')).toBe(false);
  });

  test('an item with transaction conformance can be edited and deleted', async () => {
    const { api, item } = createItemApi();
    const store = await show(api, item);
    expect(manager(store, 'canEdit')).toBe(true);
    expect(manager(store, 'canDelete')).toBe(true);
  });
});

describe('Management - external forms', () => {
  test('an edit-form link replaces the internal Edit action in auto mode', async () => {
    const { api, item } = createItemApi();
    item.addLink({ href: EDIT_FORM_URL, rel: 'edit-form', title: 'Edit externally' });
    const store = await show(api, item);
    expect(manager(store, 'externalEditLink').getAbsoluteUrl()).toBe(EDIT_FORM_URL);
    expect(manager(store, 'canEdit')).toBe(false);
    // Delete has no external counterpart and stays available
    expect(manager(store, 'canDelete')).toBe(true);
  });

  test('a create-form link replaces the internal Add actions in auto mode', async () => {
    const api = API.minimalApi().addItemTransactionsExtension().addCollectionTransactionsExtension();
    api.addCollection('collection');
    api.root.addLink({ href: CREATE_FORM_URL, rel: 'create-form', title: 'Create externally' });
    const store = await show(api, api.root);
    expect(manager(store, 'externalCreateLink').getAbsoluteUrl()).toBe(CREATE_FORM_URL);
    expect(manager(store, 'canAddCollections')).toBe(false);
    expect(manager(store, 'canAddItems')).toBe(false);
  });

  test('external mode offers the links without login and hides the internal actions', async () => {
    const { api, item } = createItemApi();
    item.addLink({ href: EDIT_FORM_URL, rel: 'edit-form', title: 'Edit externally' });
    // Login and preflight requirements stay at their defaults (true)
    const store = await show(api, item, { transactions: 'external' });
    expect(manager(store, 'externalEditLink').getAbsoluteUrl()).toBe(EDIT_FORM_URL);
    expect(manager(store, 'canEdit')).toBe(false);
    expect(manager(store, 'canDelete')).toBe(false);
    expect(manager(store, 'canManage')).toBe(true);
  });

  test('external mode without form links offers no management', async () => {
    const { api, item } = createItemApi();
    const store = await show(api, item, { transactions: 'external' });
    expect(manager(store, 'canManage')).toBe(false);
  });

  test('internal mode ignores form links', async () => {
    const { api, item } = createItemApi();
    item.addLink({ href: EDIT_FORM_URL, rel: 'edit-form', title: 'Edit externally' });
    const store = await show(api, item, { ...ENABLED, transactions: 'internal' });
    expect(manager(store, 'externalEditLink')).toBeNull();
    expect(manager(store, 'canEdit')).toBe(true);
  });

  test('off disables all management capabilities', async () => {
    const { api, item } = createItemApi();
    item.addLink({ href: EDIT_FORM_URL, rel: 'edit-form', title: 'Edit externally' });
    const store = await show(api, item, { ...ENABLED, transactions: 'off' });
    expect(manager(store, 'canManage')).toBe(false);
  });

  test('only the first form link with a suitable media type is used', async () => {
    const { api, item } = createItemApi();
    item.addLink({ href: EDIT_FORM_URL + '.json', rel: 'edit-form', title: 'Machine-readable', type: 'application/json' });
    item.addLink({ href: EDIT_FORM_URL, rel: 'edit-form', title: 'Edit externally', type: 'text/html' });
    item.addLink({ href: EDIT_FORM_URL + '/2', rel: 'edit-form', title: 'Second editor' });
    const store = await show(api, item);
    expect(manager(store, 'externalEditLink').title).toBe('Edit externally');
  });
});

describe('Management - OPTIONS preflight', () => {
  test('Edit and Delete are available only when the Allow header permits them', async () => {
    const { api, item } = createItemApi();
    const store = await show(api, item, PREFLIGHT, { [item.getAbsoluteUrl()]: ['GET', 'PUT', 'DELETE'] });
    await waitForPermissions(store, item.getAbsoluteUrl());
    expect(manager(store, 'canEdit')).toBe(true);
    expect(manager(store, 'canDelete')).toBe(true);
  });

  test('management is not available when the Allow header omits write methods', async () => {
    const { api, item } = createItemApi();
    const store = await show(api, item, PREFLIGHT, { [item.getAbsoluteUrl()]: ['GET'] });
    await waitForPermissions(store, item.getAbsoluteUrl());
    expect(manager(store, 'canManage')).toBe(false);
  });

  test('the OPTIONS request carries configured query parameters', async () => {
    const { api, item } = createItemApi();
    const requests = recordOptionsRequests(item.getAbsoluteUrl());
    const store = await show(api, item, { ...PREFLIGHT, requestQueryParameters: { token: 'test-token' } }, { [item.getAbsoluteUrl()]: ['GET', 'PUT', 'DELETE'] });
    // The permissions are stored without the query parameters
    await waitForPermissions(store, item.getAbsoluteUrl());
    expect(requests).toEqual([`${item.getAbsoluteUrl()}?token=test-token`]);
    expect(manager(store, 'canEdit')).toBe(true);
  });

  test('permissions are kept when the token is renewed', async () => {
    const { api, item } = createItemApi();
    await api.createServer(server);
    await mockOptions(server, item.getAbsoluteUrl(), ['GET', 'PUT', 'DELETE']);
    const authConfig = { type: 'apiKey', in: 'header', name: 'X-API-Key' };
    const { store } = createTestStore({ catalogUrl: api.root.getAbsoluteUrl(), ...PREFLIGHT, authConfig });
    await store.dispatch('auth/updateMethod', authConfig);
    // A login, e.g. before an OIDC silent renew
    await store.getters['auth/method'].changeListener(true, 'token-1');
    await store.dispatch('load', { url: item.getAbsoluteUrl(), show: true });
    await waitForPermissions(store, item.getAbsoluteUrl());

    const requests = recordOptionsRequests(item.getAbsoluteUrl());
    await store.getters['auth/method'].changeListener(true, 'token-2');
    expect(manager(store, 'canEdit')).toBe(true);
    expect(requests).toEqual([]);
  });

  test('Add Collection is available only when the Allow header permits POST', async () => {
    const api = API.minimalApi().addCollectionTransactionsExtension();
    api.addCollection('collection');
    // The permissions apply to the collections URL without query parameters
    const url = api.collections.getAbsoluteUrl();
    const store = await show(api, api.root, PREFLIGHT, { [url]: ['GET', 'POST'] });
    await waitForPermissions(store, url);
    expect(manager(store, 'canAddCollections')).toBe(true);
  });
});
