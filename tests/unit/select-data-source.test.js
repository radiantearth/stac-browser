// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { h } from 'vue';
import { createTestStore, mountWithStore, useMockServer } from './app.js';
import { mockStacResource } from '../helpers/msw.js';
import CONFIG from '../../config.js';
import i18n, { loadMessages } from '../../src/i18n.js';
import SelectDataSource from '../../src/views/SelectDataSource.vue';
import LanguageChooser from '../../src/components/LanguageChooser.vue';

// The start page without a configured catalog

const catalogs = JSON.parse(readFileSync(`${import.meta.dirname}/../fixtures/templates/catalogs.json`, 'utf-8'));

const server = useMockServer();

describe('Data source selection', () => {
  let wrapper, router;
  beforeEach(async () => {
    await mockStacResource(server, 'https://stacindex.org/api/catalogs', catalogs);
    router = { push: vi.fn() };
    const { store } = createTestStore();
    wrapper = await mountWithStore(SelectDataSource, { store, mocks: { $router: router }, stubs: { WidgetHook: true } });
  });

  test('lists the catalogs of STAC Index', () => {
    const entries = wrapper.findAll('.stac-index button');
    expect(entries).toHaveLength(catalogs.filter(catalog => catalog.access !== 'private').length);
    for (const entry of entries) {
      expect(entry.findAll('strong')).toHaveLength(1);
      expect(entry.text()).toMatch(/API|Catalog/);
    }
  });

  test('has an input for the URL and a button to load it', () => {
    expect(wrapper.find('#url').attributes('placeholder')).toMatch(/^https:/);
    expect(wrapper.find('button[type="submit"]').text()).toBe('Load');
  });

  test('shows an error while typing an invalid URL', async () => {
    await wrapper.find('#url').setValue('not-a-valid-url');
    expect(wrapper.text()).toMatch(/the url is invalid/i);
  });

  test('loads a valid URL', async () => {
    await wrapper.find('#url').setValue('https://stac.example/api/');
    await wrapper.find('form').trigger('submit');
    expect(router.push).toHaveBeenCalledWith('/external/stac.example/api/');
  });

  test('a click on an entry of STAC Index loads it', async () => {
    const first = catalogs.find(catalog => catalog.access !== 'private');
    await wrapper.find('.stac-index button').trigger('click');
    expect(router.push).toHaveBeenCalledWith(`/external/${first.url.replace('https://', '')}`);
  });
});

describe('Language chooser', () => {
  const LANGUAGE_EXT = 'https://stac-extensions.github.io/language/v1.0.0/schema.json';

  // The dropdown renders the menu only while it is open
  const DropdownStub = {
    setup: (props, { slots }) => () => h('div', [h('button', { class: 'toggle' }, slots['button-content']?.()), slots.default?.()])
  };
  const ItemStub = { setup: (props, { slots }) => () => h('div', { class: 'lang-item' }, slots.default?.()) };

  // A catalog in Danish, optionally with an English version
  function catalog(alternates = true) {
    const url = 'https://lang.example/catalog.json';
    const data = {
      type: 'Catalog', stac_version: '1.1.0', stac_extensions: [LANGUAGE_EXT], id: 'language-test', description: 'Test',
      language: { code: 'da', name: 'Dansk', alternate: 'Danish' },
      languages: alternates ? [{ code: 'en', name: 'English' }] : [],
      links: alternates ? [{ rel: 'alternate', href: 'https://lang.example/en/catalog.json', hreflang: 'en' }] : []
    };
    return { url, data };
  }

  async function mountChooser(props) {
    // The page of the data, otherwise the store resolves the path / without a catalog
    const { store } = createTestStore({}, props.data ? { path: props.data.url.replace('https://', '/external/') } : {});
    let data = null;
    if (props.data) {
      await mockStacResource(server, props.data.url, props.data.data);
      await store.dispatch('load', { url: props.data.url });
      data = store.getters.getStac(props.data.url);
    }
    const wrapper = await mountWithStore(LanguageChooser, {
      store,
      props: { locales: CONFIG.supportedLocales, currentLocale: 'en', uiLanguage: 'en', ...props, data },
      stubs: { BDropdown: DropdownStub, BDropdownItem: ItemStub, BPopover: true }
    });
    const label = wrapper.find('.toggle').text();
    const checked = wrapper.findAll('.lang-item').filter(item => !item.find('svg').classes().includes('hide')).map(item => item.find('.title').text());
    return { wrapper, label, checked };
  }

  test('offers all languages of the UI', async () => {
    const { wrapper, label, checked } = await mountChooser({});
    expect(label).toBe('Language: English');
    expect(wrapper.findAll('.lang-item')).toHaveLength(CONFIG.supportedLocales.length);
    expect(checked).toEqual(['English']);
  });

  test('shows both languages if the UI and the data language differ', async () => {
    const { label, checked } = await mountChooser({ data: catalog() });
    expect(label).toBe('Language: English + Dansk');
    expect(checked).toEqual([]);
  });

  test('shows only the UI language if the data is in a regional variant of it', async () => {
    const url = 'https://lang.example/be/fr/catalog.json';
    const data = {
      type: 'Catalog', stac_version: '1.1.0', stac_extensions: [LANGUAGE_EXT], id: 'language-test', description: 'Test',
      language: { code: 'fr-BE', name: 'Français (Belgique)' },
      languages: [{ code: 'da', name: 'Dansk' }],
      links: [{ rel: 'alternate', href: 'https://lang.example/be/catalog.json', hreflang: 'da' }]
    };
    await loadMessages('fr');
    i18n.global.locale = 'fr';
    try {
      const { label } = await mountChooser({ data: { url, data }, currentLocale: 'fr', uiLanguage: 'fr' });
      expect(label).toBe('Langue: Français');
    } finally {
      i18n.global.locale = 'en';
    }
  });

  test('shows only the UI language if the data is not available in other languages', async () => {
    const { label } = await mountChooser({ data: catalog(false) });
    expect(label).toBe('Language: English');
  });
});
