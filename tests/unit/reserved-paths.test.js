// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createTestStore, useMockServer } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import getRoutes from '../../src/router/index.js';

// Browser paths of a configured catalog that start with a reserved route
// (e.g. validation or external) get the /browse prefix so that they don't
// open the wrong view.

const MAIN_URL = 'https://main.example/catalog.json';

const CHILDREN = [
  { url: 'https://main.example/validation/collection.json', path: '/browse/validation/collection.json' },
  { url: 'https://main.example/external/foo/collection.json', path: '/browse/external/foo/collection.json' },
  { url: 'https://main.example/browse/collection.json', path: '/browse/browse/collection.json' },
  { url: 'https://main.example/products/collection.json', path: '/products/collection.json' }
];

const server = useMockServer();

describe('Reserved browser paths', () => {
  let store, config;
  beforeEach(async () => {
    const catalog = new StaticCatalog({ url: MAIN_URL });
    for (const child of CHILDREN) {
      catalog.addCollection({ url: child.url });
    }
    await catalog.createServer(server);
    config = { catalogUrl: MAIN_URL };
    ({ store } = createTestStore(config));
    await store.dispatch('load', { url: MAIN_URL, show: true });
  });

  test('links to children in reserved folders get the /browse prefix', () => {
    const paths = store.getters.catalogs.map(child => store.getters.toBrowserPath(child));
    expect(paths).toEqual(CHILDREN.map(child => child.path));
  });

  // The URL that the browse view loads for the browser path (props of the route and BrowseMixin.browse)
  function openedUrl(path) {
    const router = createRouter({ history: createMemoryHistory(), routes: getRoutes(config) });
    const route = router.resolve(path);
    expect(route.name).toBe('browse');
    const props = route.matched[0].props.default(route);
    return store.getters.fromBrowserPath(props.path || '/');
  }

  test.each(CHILDREN)('opens $path in the browse view', ({ url, path }) => {
    expect(openedUrl(path)).toBe(url);
  });

  test('opens /browse/ as the root catalog', () => {
    expect(openedUrl('/browse/')).toBe(MAIN_URL);
  });
});
