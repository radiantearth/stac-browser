// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';
import { createTestStore, mountWithStore } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { createSTAC } from '../../src/models/stac.js';
import { getIgnoredFields } from '../../src/ignored-metadata.js';
import MetadataGroups from '../../src/components/MetadataGroups.vue';

// The metadata of Items and assets

const ITEM_URL = 'https://stac.example/item.json';
const HISTOGRAM = { count: 4, min: 0, max: 3, buckets: [5, 10, 2] };

function createItem(configure) {
  const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
  const item = catalog.addItem({ url: ITEM_URL });
  configure(item);
  return createSTAC(item.build(), ITEM_URL);
}

// Like Item.vue and AssetAlternative.vue show it
function mountMetadata(data, type) {
  const { store } = createTestStore();
  return mountWithStore(MetadataGroups, { store, props: { data, type, ignoreFields: getIgnoredFields(data), title: type === 'Asset' ? '' : true } });
}

describe('HTML in the metadata is escaped', () => {
  test('proj:wkt2', async () => {
    const item = createItem(builder => builder.setMetadata({ 'proj:wkt2': 'PROJCRS["x</pre><img src=x onerror="window.__xss=true">"]' }));
    const wrapper = await mountMetadata(item, 'Item');
    const wkt = wrapper.findAll('pre').find(pre => pre.text().includes('PROJCRS'));
    expect(wkt.text()).toContain('<img src=x onerror=');
    expect(wrapper.find('img[src="x"]').exists()).toBe(false);
  });

  test('other formatted properties', async () => {
    const payload = '<img src=x onerror="window.__xss=true">';
    const item = createItem(builder => builder.setMetadata({ 'grid:code': `FOO-${payload}`, 'processing:software': { [payload]: payload } }));
    const wrapper = await mountMetadata(item, 'Item');
    expect(wrapper.text()).toContain(`FOO-${payload}`);
    expect(wrapper.text()).toContain(`${payload} (${payload})`);
    expect(wrapper.find('img[src="x"]').exists()).toBe(false);
  });
});

describe('Histograms are shown as chart', () => {
  test('raster:histogram in the Item properties', async () => {
    const item = createItem(builder => {
      builder.setMetadata({ 'raster:histogram': HISTOGRAM });
      builder.addToExtensions('https://stac-extensions.github.io/raster/v2.0.0/schema.json');
    });
    const wrapper = await mountMetadata(item, 'Item');
    expect(wrapper.find('.histogram canvas').exists()).toBe(true);
  });

  test('migrated raster:bands of an asset', async () => {
    const item = createItem(builder => {
      builder.data.assets = {
        data: {
          href: 'https://stac.example/data.tif',
          type: 'image/tiff; application=geotiff',
          title: 'Raster Data',
          roles: ['data'],
          'raster:bands': [{ data_type: 'uint8', histogram: HISTOGRAM }]
        }
      };
      builder.addToExtensions('https://stac-extensions.github.io/raster/v1.1.0/schema.json');
    });
    const wrapper = await mountMetadata(item.getAsset('data'), 'Asset');
    expect(wrapper.find('.metadata-table .histogram canvas').exists()).toBe(true);
  });
});
