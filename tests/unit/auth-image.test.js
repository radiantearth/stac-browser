// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createTestStore, useMockServer } from './app.js';
import { hasHeader, hasQuery, mockImage } from '../helpers/msw.js';
import AuthImage from '../../src/components/AuthImage.vue';

// Images that are loaded with the configured credentials

const ROOT_URL = 'https://stac.example/catalog.json';
const THUMB_URL = 'https://stac.example/thumb.png';

const server = useMockServer();

// A store that is logged in with the given method
async function loggedIn(authConfig) {
  const { store } = createTestStore({ catalogUrl: ROOT_URL, authConfig });
  if (authConfig) {
    await store.dispatch('auth/updateMethod', authConfig);
    await store.dispatch('auth/updateCredentials', 'secret');
  }
  return store;
}

async function mountImage(store, props) {
  const wrapper = mount(AuthImage, { props, global: { plugins: [store] } });
  await vi.waitFor(async () => {
    await flushPromises();
    expect(wrapper.find('img').exists()).toBe(true);
  });
  return wrapper;
}

test('images are loaded with the auth header via object URLs', async () => {
  // Without the header the request fails and the image falls back to the plain URL
  const requests = await mockImage(server, THUMB_URL, hasHeader('x-api-key', 'secret'));
  const store = await loggedIn({ type: 'apiKey', in: 'header', name: 'X-API-Key' });
  const wrapper = await mountImage(store, { src: THUMB_URL });
  expect(wrapper.find('img').attributes('src')).toMatch(/^blob:/);
  expect(requests).toHaveLength(1);
});

test('images carry the private query parameter without object URLs', async () => {
  const requests = await mockImage(server, THUMB_URL, hasQuery('API_KEY', 'secret'));
  const store = await loggedIn({ type: 'apiKey', in: 'query', name: 'API_KEY' });
  const wrapper = await mountImage(store, { src: THUMB_URL });
  expect(wrapper.find('img').attributes('src')).toBe(`${THUMB_URL}?API_KEY=secret`);
  // The browser loads the image itself
  expect(requests).toHaveLength(0);
});

test('images on external domains are loaded without credentials', async () => {
  const external = 'https://other.example/thumb.png';
  const requests = await mockImage(server, external);
  const store = await loggedIn({ type: 'apiKey', in: 'header', name: 'X-API-Key' });
  const wrapper = await mountImage(store, { src: external });
  expect(wrapper.find('img').attributes('src')).toBe(external);
  expect(requests).toHaveLength(0);
});

test('images load natively when no authentication is configured', async () => {
  const store = await loggedIn(null);
  const wrapper = await mountImage(store, { src: THUMB_URL });
  expect(wrapper.find('img').attributes('src')).toBe(THUMB_URL);
});

test('images that fail to load are hidden, unless broken images are shown', async () => {
  const store = await loggedIn(null);
  const hidden = await mountImage(store, { src: THUMB_URL });
  await hidden.find('img').trigger('error');
  expect(hidden.find('img').exists()).toBe(false);
  expect(hidden.emitted('error')).toHaveLength(1);

  const kept = await mountImage(store, { src: THUMB_URL, showBroken: true });
  await kept.find('img').trigger('error');
  expect(kept.find('img').attributes('src')).toBe(THUMB_URL);
});
