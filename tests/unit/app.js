import { vi, beforeAll, afterEach, afterAll } from 'vitest';
import { setupServer } from 'msw/node';
import { flushPromises, mount } from '@vue/test-utils';
import defaultConfig from '../../config.js';
import getStore from '../../src/store/index.js';
import i18n, { loadDefaultMessages } from '../../src/i18n.js';

// The store only reads currentRoute and calls push/replace
export function fakeRouter(route = {}) {
  return {
    currentRoute: { value: { name: 'browse', path: '/', fullPath: '/', query: {}, params: {}, hash: '', ...route } },
    push: vi.fn(),
    replace: vi.fn(),
    isReady: async () => {}
  };
}

export function createTestStore(config = {}, route = {}) {
  const router = fakeRouter(route);
  // Clone the defaults, stores in strict mode must not share objects such as requestHeaders
  const store = getStore({ ...structuredClone(defaultConfig), ...config }, router);
  return { store, router };
}

// Registers the lifecycle hooks, call it at the top level of a test file.
// The fixture instances register their endpoints with instance.createServer(server).
export function useMockServer() {
  const server = setupServer();
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
  return server;
}

// Mounts a component with the store and the texts of the UI, and waits for the async components
export async function mountWithStore(component, { store, props = {}, provide = {}, stubs = {}, mocks = {} } = {}) {
  await loadDefaultMessages();
  const wrapper = mount(component, { props, global: { plugins: [store, i18n], provide, stubs, mocks }, attachTo: document.body });
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
  return wrapper;
}
