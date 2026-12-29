// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { WIDGET_TEST_HOST } from '../e2e/widgets.config.js';

// The widgets of tests/e2e/widgets.config.js are only shown for catalogs at WIDGET_TEST_HOST
vi.mock('../../widgets.config.js', () => import('../e2e/widgets.config.js'));

const { default: WidgetHook } = await import('../../src/plugins/WidgetHook.vue');

const CATALOG = { isCollection: false };
const COLLECTION = { isCollection: true };

// Pre-defined widgets are loaded asynchronously
async function settle() {
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
}

async function mountHooks(ids, { url = `${WIDGET_TEST_HOST}catalog.json`, data = CATALOG, context = {}, state = reactive({ url, data }) } = {}) {
  const store = { state, getters: {} };
  const Hooks = defineComponent({
    name: 'Hooks',
    render: () => ids.map(id => h(WidgetHook, { id, context }))
  });
  const wrapper = mount(Hooks, { global: { mocks: { $store: store, $t: key => key } } });
  await settle();
  return wrapper;
}

const widgets = (wrapper, name) => wrapper.findAll(`.test-widget[data-widget="${name}"]`);

test('renders custom and pre-defined widgets in their hooks', async () => {
  const wrapper = await mountHooks(['root-start', 'view-catalog-meta-start', 'view-catalog-intro-end']);
  expect(widgets(wrapper, 'A').map(w => w.text())).toEqual(['Widget A']);
  expect(widgets(wrapper, 'B').map(w => w.text())).toEqual(['Widget B']);
  expect(widgets(wrapper, 'intro').map(w => w.text())).toEqual(['Intro end']);
  expect(wrapper.find('.alert').text()).toContain('Pre-defined widget');
});

test('shows widgets only if their condition is met', async () => {
  expect((await mountHooks(['view-catalog-meta-end'], { data: CATALOG })).text()).not.toContain('Collections only');
  expect((await mountHooks(['view-catalog-meta-end'], { data: COLLECTION })).text()).toContain('Collections only');
});

test('widgets in different hooks do not replace each other when they render again', async () => {
  const state = reactive({ url: `${WIDGET_TEST_HOST}catalog.json`, data: CATALOG });
  const wrapper = await mountHooks(['root-start', 'view-catalog-meta-start', 'view-catalog-meta-end'], { state });
  expect(widgets(wrapper, 'A')).toHaveLength(1);
  expect(widgets(wrapper, 'B')).toHaveLength(1);
  expect(wrapper.text()).not.toContain('Collections only');

  // Navigating from the catalog to a collection renders the hooks again
  state.data = COLLECTION;
  await settle();
  expect(widgets(wrapper, 'A')).toHaveLength(1);
  expect(widgets(wrapper, 'B')).toHaveLength(1);
  expect(wrapper.text()).toContain('Collections only');
});

test('passes the asset to widgets in asset hooks', async () => {
  const asset = { type: 'application/json', title: 'Metadata' };
  const wrapper = await mountHooks(['asset-actions-end'], { context: { asset } });
  // The asset from the hook takes precedence over the configured one
  expect(widgets(wrapper, 'asset').map(w => w.text())).toEqual(['JSON asset: Metadata']);
  // Pre-defined widgets don't render the hook data as attributes
  const alert = wrapper.find('.alert');
  expect(alert.text()).toContain('Asset alert');
  expect(alert.attributes('asset')).toBeUndefined();

  const other = await mountHooks(['asset-actions-end'], { context: { asset: { type: 'image/png' } } });
  expect(other.find('.test-widget').exists()).toBe(false);
});

test('does not show widgets for other catalogs', async () => {
  const wrapper = await mountHooks(['root-start', 'view-catalog-meta-start'], { url: 'https://stac.example/catalog.json' });
  expect(wrapper.find('.test-widget').exists()).toBe(false);
  expect(wrapper.find('.alert').exists()).toBe(false);
});
