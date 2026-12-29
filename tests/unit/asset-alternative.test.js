// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { h } from 'vue';
import { createTestStore, mountWithStore } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { createSTAC } from '../../src/models/stac.js';
import Asset from '../../src/components/Asset.vue';

// Item asset definitions of Collections (#1074)

const COLLECTION_URL = 'https://stac.example/collection.json';

function itemAssetDefinition(definition) {
  const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
  const collection = catalog.addCollection({ url: COLLECTION_URL });
  collection.setMetadata({ item_assets: { model: definition } });
  // Like the Catalog view lists them
  return createSTAC(collection.build(), COLLECTION_URL).item_assets.model;
}

// Renders all tabs and the body of the accordion item
const SlotsStub = { setup: (props, { slots }) => () => h('div', [slots.title?.(), slots.default?.()]) };
const TabStub = { props: ['title'], setup: (props, { slots }) => () => h('div', { class: 'tab', 'data-title': props.title }, slots.default?.()) };

// The notes of the main asset and its alternates, as the Catalog view shows the definitions (Assets with definition)
async function notesOf(asset) {
  const { store } = createTestStore();
  const wrapper = await mountWithStore(Asset, {
    store,
    props: { asset, definition: true, expand: true },
    stubs: { BAccordionItem: SlotsStub, BCard: SlotsStub, BTabs: SlotsStub, BTab: TabStub, WidgetHook: true, HrefActions: true, MetadataGroups: true }
  });
  return wrapper.findAll('.asset-alternative > p').map(note => ({ text: note.text(), key: note.find('code').text() }));
}

test('item asset definitions show their key', async () => {
  const notes = await notesOf(itemAssetDefinition({ title: 'Model', roles: ['model'] }));
  expect(notes).toEqual([{ text: expect.stringContaining('Items provide this asset with the key model.'), key: 'model' }]);
});

test('alternates of item asset definitions show the key of the main asset', async () => {
  const notes = await notesOf(itemAssetDefinition({ title: 'Model', roles: ['model'], alternate: { s3: { 'alternate:name': 'S3' } } }));
  expect(notes).toEqual([
    { text: expect.stringContaining('Items provide this asset with the key model.'), key: 'model' },
    { text: expect.stringContaining('Items provide this asset with the key model.'), key: 'model' }
  ]);
});
