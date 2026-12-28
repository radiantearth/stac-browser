// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { createTestStore, mountWithStore } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { createSTAC } from '../../src/models/stac.js';
import AssetAlternative from '../../src/components/AssetAlternative.vue';

// Item asset definitions of Collections (#1074)

const COLLECTION_URL = 'https://stac.example/collection.json';

function itemAssetDefinition(definition) {
  const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
  const collection = catalog.addCollection({ url: COLLECTION_URL });
  collection.setMetadata({ item_assets: { model: definition } });
  // Like the Catalog view lists them
  return createSTAC(collection.build(), COLLECTION_URL).item_assets.model;
}

async function mountDefinition(asset) {
  const { store } = createTestStore();
  const wrapper = await mountWithStore(AssetAlternative, { store, props: { asset, definition: true }, stubs: { WidgetHook: true, HrefActions: true, MetadataGroups: true } });
  return wrapper.find('.asset-alternative p');
}

test('item asset definitions show their key', async () => {
  const note = await mountDefinition(itemAssetDefinition({ title: 'Model', roles: ['model'] }));
  expect(note.text()).toContain('Items provide this asset with the key model.');
  expect(note.find('code').text()).toBe('model');
});

test('alternates of item asset definitions show the key of the main asset', async () => {
  const definition = itemAssetDefinition({ title: 'Model', roles: ['model'], alternate: { s3: { 'alternate:name': 'S3' } } });
  // Like Asset.vue creates the tabs of the alternates
  const note = await mountDefinition(definition.alternate.s3.fillAlternate());
  expect(note.text()).toContain('Items provide this asset with the key model.');
  expect(note.find('code').text()).toBe('model');
});
