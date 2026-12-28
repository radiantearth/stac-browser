// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { h } from 'vue';
import { mount } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { createTestStore, useMockServer } from './app.js';
import { viewerMocks } from './helpers.js';
import { mockStacError } from '../helpers/msw.js';
import { getErrorCode, getErrorMessage } from '../../src/store/utils.js';
import ErrorAlert from '../../src/components/ErrorAlert.vue';

// The error of a page that can't be loaded, as Browse.vue shows it.
// The messages aren't loaded, so i18n returns the keys.

const MISSING_URL = 'https://example.com/does-not-exist';

const server = useMockServer();

async function loadError() {
  const { store } = createTestStore();
  await store.dispatch('load', { url: MISSING_URL, show: true });
  return store.getters.error;
}

test('404 shows "not found" with the error code', async () => {
  await mockStacError(server, MISSING_URL, 404, 'Not Found');
  const error = await loadError();
  expect(getErrorMessage(error)).toBe('errors.notFound');
  expect(getErrorCode(error)).toBe(404);
});

test('a 500 response shows the description of the server', async () => {
  await mockStacError(server, MISSING_URL, 500, 'Internal Server Error');
  expect(getErrorMessage(await loadError())).toBe('Internal Server Error');
});

test('a 500 response without description shows a generic server error', async () => {
  server.use(http.get(MISSING_URL, () => new HttpResponse(null, { status: 500 })));
  const error = await loadError();
  expect(getErrorMessage(error)).toBe('errors.serverError');
  expect(getErrorCode(error)).toBe(500);
});

test('the description of a STAC API error is shown', async () => {
  await mockStacError(server, MISSING_URL, 410, 'Collection has been permanently removed');
  const error = await loadError();
  expect(getErrorMessage(error)).toBe('Collection has been permanently removed');
  expect(getErrorCode(error)).toBe(410);
});

test('the alert shows the description, the error code and the URL', () => {
  const wrapper = mount(ErrorAlert, {
    props: { url: MISSING_URL, description: 'Collection has been permanently removed', id: 410 },
    global: {
      mocks: viewerMocks,
      stubs: { BAlert: { setup: (props, { slots }) => () => h('div', slots.default?.()) } }
    }
  });
  expect(wrapper.find('.description dd').text()).toBe('Collection has been permanently removed');
  expect(wrapper.find('.id code').text()).toBe('410');
  expect(wrapper.find('.url code').text()).toBe(MISSING_URL);
});
