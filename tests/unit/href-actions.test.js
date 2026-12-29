// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { h } from 'vue';
import { createTestStore, mountWithStore } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { createSTAC } from '../../src/models/stac.js';
import AuthUtils from '../../src/components/auth/utils.js';
import HrefActions from '../../src/components/HrefActions.vue';
import Assets from '../../src/components/Assets.vue';
import ShowAssetLinkMixin from '../../src/components/ShowAssetLinkMixin.js';
import FileViewerModal from '../../src/components/viewers/FileViewerModal.vue';

// The buttons for assets and links

const ROOT_URL = 'https://stac.example/catalog.json';
const ITEM_URL = 'https://stac.example/item.json';
const API_KEY_HEADER = { type: 'apiKey', in: 'header', name: 'X-API-Key' };

// JavaScript downloads need a secure context, which happy-dom doesn't report
const secureContext = window.isSecureContext;
beforeEach(() => {
  window.isSecureContext = true;
});
afterEach(() => {
  window.isSecureContext = secureContext;
});

function createAsset(asset, metadata = {}) {
  const catalog = new StaticCatalog({ url: ROOT_URL });
  const item = catalog.addItem({ url: ITEM_URL });
  item.data.assets.test = asset;
  item.setMetadata(metadata);
  return createSTAC(item.build(), ITEM_URL).getAsset('test');
}

async function setup({ loggedIn = false, ...config } = {}) {
  const { store } = createTestStore({ catalogUrl: ROOT_URL, ...config });
  if (loggedIn) {
    await store.dispatch('auth/updateMethod', API_KEY_HEADER);
    await store.dispatch('auth/updateCredentials', 'secret');
  }
  return store;
}

async function mountActions(store, asset, { props = {}, provide = {} } = {}) {
  const wrapper = await mountWithStore(HrefActions, {
    store,
    props: { data: asset, isAsset: true, auth: AuthUtils.resolveAuth(asset), ...props },
    provide
  });
  const buttons = () => wrapper.findAll('.href-actions > *');
  const button = text => buttons().find(b => b.text().includes(text));
  return { wrapper, buttons, button };
}

// The buttons in the footer of the dialog of the viewers
async function mountFooter(store, asset) {
  const ModalStub = { setup: (props, { slots }) => () => h('div', slots.footer?.({ close() {} })) };
  const wrapper = await mountWithStore(FileViewerModal, { store, props: { data: asset, title: 'File', modelValue: true }, stubs: { BModal: ModalStub } });
  const button = text => wrapper.findAll('.href-actions > *').find(b => b.text().includes(text));
  return { wrapper, button };
}

describe('External viewer actions', () => {
  const vector = { href: 'https://stac.example/data.geojson', type: 'application/geo+json', title: 'Vector Data', roles: ['data'] };

  test('are shown without authentication', async () => {
    const { button } = await mountActions(await setup(), createAsset(vector));
    expect(button('Placemark')).toBeDefined();
  });

  test('are hidden when header credentials are required', async () => {
    const store = await setup({ loggedIn: true, authConfig: API_KEY_HEADER });
    const { button } = await mountActions(store, createAsset(vector));
    expect(button('Download')).toBeDefined();
    expect(button('Placemark')).toBeUndefined();
  });

  test('open GeoJSON stored as .json only with the GeoJSON media type', async () => {
    const store = await setup();
    const geojson = await mountActions(store, createAsset({ ...vector, href: 'https://stac.example/data.json' }));
    expect(geojson.button('kepler.gl')).toBeDefined();
    const json = await mountActions(store, createAsset({ ...vector, href: 'https://stac.example/data.json', type: 'application/json' }));
    expect(json.button('kepler.gl')).toBeUndefined();
  });
});

describe('Asset downloads with header credentials', () => {
  const netcdf = href => ({ href, type: 'application/x-netcdf', title: 'NetCDF Data', roles: ['data'] });

  test('external assets are linked directly', async () => {
    const href = 'https://other.example/data.nc';
    const store = await setup({ loggedIn: true, authConfig: API_KEY_HEADER });
    const { button } = await mountActions(store, createAsset(netcdf(href)));
    expect(button('Download').attributes('href')).toBe(href);
  });

  test('assets on the catalog host are downloaded with JavaScript', async () => {
    const store = await setup({ loggedIn: true, authConfig: API_KEY_HEADER });
    const { button } = await mountActions(store, createAsset(netcdf('https://stac.example/data.nc')));
    expect(button('Download').attributes('href')).toBeUndefined();
  });

  test('assets with auth:refs on an allowed domain are downloaded with JavaScript', async () => {
    const store = await setup({ loggedIn: true, authConfig: API_KEY_HEADER, allowedDomains: ['provider.example'] });
    const asset = createAsset(
      { ...netcdf('https://zipper.provider.example/products/1/data.nc'), 'auth:refs': ['apikey'] },
      { 'auth:schemes': { apikey: API_KEY_HEADER } }
    );
    const { button } = await mountActions(store, asset);
    expect(button('Download').attributes('href')).toBeUndefined();
  });
});

describe('STAC Authentication extension', () => {
  test('an unsupported scheme shows an error on the login attempt', async () => {
    const oauth = {
      type: 'oauth2',
      flows: { authorizationCode: { authorizationUrl: 'https://auth.example/authorize', tokenUrl: 'https://auth.example/token', scopes: {} } }
    };
    const store = await setup();
    const asset = createAsset(
      { href: 'https://stac.example/data.tif', type: 'image/tiff; application=geotiff', roles: ['data'], 'auth:refs': ['oauth'] },
      { 'auth:schemes': { oauth } }
    );
    const { button } = await mountActions(store, asset);
    await button('Authentication required').trigger('click');
    expect(store.state.globalError.error.message).toMatch(/is not supported by STAC Browser/i);
  });
});

describe('Files with a viewer', () => {
  const text = { href: 'https://stac.example/notes.txt', type: 'text/plain', title: 'Notes', roles: ['data'] };

  test('plain text has no separate open button', async () => {
    const { button, wrapper } = await mountActions(await setup(), createAsset(text));
    expect(button('Show content')).toBeDefined();
    expect(wrapper.find(`a[href="${text.href}"]`).exists()).toBe(false);
  });

  test('plain text that needs headers keeps the download button', async () => {
    const { button } = await mountActions(await setup(), createAsset({ ...text, headers: { 'X-Key': 'a' } }));
    expect(button('Show content')).toBeDefined();
    expect(button('Download')).toBeDefined();
  });

  test('the dialog of the viewer offers to copy the URL', async () => {
    const { button } = await mountFooter(await setup(), createAsset(text));
    expect(button('Copy URL')).toBeDefined();
    expect(button('Show content')).toBeUndefined();
  });
});

describe('Images', () => {
  // The selection of the map of the Item page
  const mapSelection = { isShown: () => false, isOnMap: () => false, isSelected: () => false, isThumbnail: () => false };

  test('thumbnails have the image viewer and can be shown on the map', async () => {
    const thumbnail = createAsset({ href: 'https://stac.example/thumbnail.png', type: 'image/png', title: 'Thumbnail', roles: ['thumbnail'] });
    const { button } = await mountActions(await setup(), thumbnail, { provide: { mapSelection } });
    expect(button('Show image')).toBeDefined();
    expect(button('Show on map')).toBeDefined();
  });

  test('graphics have the image viewer, but are not shown on the map', async () => {
    const chart = createAsset({ href: 'https://stac.example/chart.png', type: 'image/png', title: 'Chart', roles: ['graphic'] });
    const { button } = await mountActions(await setup(), chart, { provide: { mapSelection } });
    expect(button('Show image')).toBeDefined();
    expect(button('Show on map')).toBeUndefined();
  });

  test('the only asset of an Item apart from its thumbnails is expanded', async () => {
    const catalog = new StaticCatalog({ url: ROOT_URL });
    const item = catalog.addItem({ url: ITEM_URL });
    item.data.assets = {
      thumbnail: { href: 'https://stac.example/thumbnail.png', type: 'image/png', title: 'Thumbnail', roles: ['thumbnail'] },
      data: { href: 'https://stac.example/data.tif', type: 'image/tiff; application=geotiff', title: 'Data file', roles: ['data'] }
    };
    const stac = createSTAC(item.build(), ITEM_URL);
    // The assets and the thumbnails of the Item page (ShowAssetLinkMixin)
    const { assets, thumbnails } = ShowAssetLinkMixin.computed;
    const page = { data: stac, isReferenceEqual: ShowAssetLinkMixin.methods.isReferenceEqual };
    page.thumbnails = thumbnails.call(page);
    const isThumbnail = asset => ShowAssetLinkMixin.methods.isThumbnail.call(page, asset);
    const wrapper = await mountWithStore(Assets, {
      store: await setup(),
      props: { assets: assets.call(page), autoExpand: true },
      provide: { mapSelection: { ...mapSelection, isThumbnail } },
      stubs: { Asset: { name: 'AssetStub', props: ['asset', 'expand', 'definition'], render: () => null } }
    });
    const expanded = wrapper.findAllComponents({ name: 'AssetStub' }).map(asset => [asset.props('asset').getKey(), asset.props('expand')]);
    expect(expanded).toEqual([['thumbnail', null], ['data', true]]);
  });
});

describe('Downloads and opening files', () => {
  // Assets are only offered for download if browsers download them: they ignore the
  // download attribute for files of other origins and show the files they can display
  async function buttonsOf(asset, { inDialog = false } = {}) {
    const store = await setup();
    const data = createAsset({ roles: ['metadata'], ...asset });
    const { button } = inDialog ? await mountFooter(store, data) : await mountActions(store, data);
    return { download: button('Download'), open: button('Open in new tab'), viewer: button('Show image') };
  }

  test('SVG files of the origin of STAC Browser are downloaded, but never opened', async () => {
    const local = { href: `${window.location.origin}/legend.svg`, type: 'image/svg+xml' };
    const actions = await buttonsOf(local);
    expect(actions.download.attributes('download')).toBeDefined();
    expect(actions.open).toBeUndefined();
    // They could run scripts with access to the storage of STAC Browser
    const footer = await buttonsOf(local, { inDialog: true });
    expect(footer.download).toBeDefined();
    expect(footer.open).toBeUndefined();
  });

  test('SVG files of other origins are shown and can be opened from the viewer', async () => {
    const legend = { href: 'https://stac.example/legend.svg', type: 'image/svg+xml' };
    const actions = await buttonsOf(legend);
    expect(actions.download).toBeUndefined();
    expect(actions.viewer).toBeDefined();
    const footer = await buttonsOf(legend, { inDialog: true });
    expect(footer.open).toBeDefined();
    expect(footer.download).toBeUndefined();
  });

  test('PDF files of other origins are opened instead of downloaded', async () => {
    const { download, open } = await buttonsOf({ href: 'https://stac.example/report.pdf', type: 'application/pdf' });
    expect(open).toBeDefined();
    expect(download).toBeUndefined();
  });

  test('files with a viewer get its button instead of the open button', async () => {
    const { viewer, open } = await buttonsOf({ href: 'https://stac.example/chart.png', type: 'image/png' });
    expect(viewer).toBeDefined();
    expect(open).toBeUndefined();
  });
});
