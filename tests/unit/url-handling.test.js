// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import { mockStacResource } from '../helpers/msw.js';
import API from '../fixtures/instances/api.js';
import { TYPES } from '../../src/components/ApiCapabilitiesMixin.js';

// Correction of the catalog URL to the URL reported by the server
// https://github.com/radiantearth/stac-browser/issues/943

// The fixture root URL (with trailing slash, as reported by the server)
const CANONICAL = 'https://stac.example/api/';
// The same URL as a user may enter it (without trailing slash)
const ENTERED = 'https://stac.example/api';

const CANONICAL_PATH = '/external/stac.example/api/';
const ENTERED_PATH = '/external/stac.example/api';

const server = useMockServer();

function createApi() {
  const api = API.defaultApi();
  api.addCollection('my-collection');
  api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search');
  api.root.addConformsTo('https://api.stacspec.org/v1.0.0/collection-search#free-text');
  return api;
}

// The handlers of the fixture are registered for the canonical URL only
async function serve(api, { entered = true } = {}) {
  await api.createServer(server);
  if (entered) {
    await mockStacResource(server, ENTERED, api.root.build());
  }
  const requests = [];
  server.events.on('request:start', ({ request }) => {
    if (request.url === ENTERED || request.url === CANONICAL) {
      requests.push(request.url);
    }
  });
  return requests;
}

// Loads the URL like the view of the route does
async function open(url, route, show = true) {
  const { store, router } = createTestStore({}, route);
  await store.dispatch('load', { url, show });
  return { store, router };
}

test('corrects a URL entered without the trailing slash', async () => {
  const requests = await serve(createApi());
  const { store, router } = await open(ENTERED, { name: 'browse', path: ENTERED_PATH });

  expect(router.replace).toHaveBeenCalledOnce();
  expect(router.replace.mock.calls[0][0].path).toBe(CANONICAL_PATH);
  // One discovery fetch for the entered URL plus one fetch for the corrected URL
  expect(requests).toEqual([ENTERED, CANONICAL]);
  expect(store.state.url).toBe(CANONICAL);
  // The conformance classes are known for the canonical URL (#943)
  expect(store.getters.supportsConformance(TYPES.Collections.FreeText, CANONICAL)).toBe(true);
});

test('does not correct the URL if there is no self link', async () => {
  const api = createApi();
  api.root.removeSelfLink();
  await serve(api);
  const { store, router } = await open(ENTERED, { name: 'browse', path: ENTERED_PATH });

  expect(router.replace).not.toHaveBeenCalled();
  expect(store.getters.supportsConformance(TYPES.Collections.FreeText, ENTERED)).toBe(true);
});

// The search page loads the catalog without showing it as page (ApiSearch.vue), the validation page shows it (BrowseMixin)
test.each([
  ['search', '/search', false],
  ['validation', '/validation', true]
])('corrects the URL on the %s page', async (name, prefix, show) => {
  await serve(createApi());
  const { router } = await open(ENTERED, { name, path: `${prefix}${ENTERED_PATH}`, query: { a: 'b' } }, show);

  expect(router.replace).toHaveBeenCalledOnce();
  expect(router.replace.mock.calls[0][0]).toMatchObject({ path: `${prefix}${CANONICAL_PATH}`, query: { a: 'b' } });
});

test('does not redirect when the entered URL matches the reported URL', async () => {
  const requests = await serve(createApi(), { entered: false });
  const { router } = await open(CANONICAL, { name: 'browse', path: CANONICAL_PATH });

  expect(router.replace).not.toHaveBeenCalled();
  expect(requests).toEqual([CANONICAL]);
});

test('corrects a URL entered with a trailing slash if the server reports none', async () => {
  const api = createApi();
  api.root.updateSelfLink({ href: ENTERED });
  await serve(api);
  const { router } = await open(CANONICAL, { name: 'browse', path: CANONICAL_PATH });

  expect(router.replace).toHaveBeenCalledOnce();
  expect(router.replace.mock.calls[0][0].path).toBe(ENTERED_PATH);
});
