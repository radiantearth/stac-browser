// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { getViewer } from '../../src/plugins/viewers.js';
import ViewerPlugin from '../../src/viewers/ViewerPlugin.js';
import plugins from '../../viewers.config.js';

const pluginFor = (type, options = {}, href = 'https://example.com/file') => {
  const plugin = getViewer({ href, type, ...options.data }, null, options);
  return plugin?.id ?? null;
};

test('chooses plugins by media type', () => {
  expect(pluginFor('application/zip')).toBe('ZIP');
  expect(pluginFor('application/x.shapefile+zip')).toBe('ZIP');
  expect(pluginFor('text/csv; charset=utf-8')).toBe('CSV');
  expect(pluginFor('Text/CSV')).toBe('CSV');
  expect(pluginFor('application/vnd.iso.19139+xml')).toBe('XML');
  expect(pluginFor('text/markdown')).toBe('Markdown');
  expect(pluginFor('text/plain; charset=utf-8')).toBe('Text');
  expect(pluginFor('Text/Plain')).toBe('Text');
  expect(pluginFor('Text/Plain; Charset="UTF-8"')).toBe('Text');
  expect(pluginFor('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('XLSX');
  expect(pluginFor('application/json')).toBe('JSON');
  expect(pluginFor('application/geo+json')).toBe('JSON');
  expect(pluginFor('application/schema+json')).toBe('JSON');
  expect(pluginFor('image/png')).toBe('Image');
  expect(pluginFor('Image/JPEG')).toBe('Image');
  // Before the XML plugin, which also matches +xml
  expect(pluginFor('image/svg+xml')).toBe('Image');
  expect(pluginFor('image/tiff; application=geotiff')).toBe(null);
});

test('doesn\'t show images that need the headers of the asset', () => {
  expect(pluginFor('image/png', { data: { headers: { 'X-Key': 'abc' } } })).toBe(null);
  expect(pluginFor('image/png', { data: { headers: {} } })).toBe('Image');
});

test('ignores invalid media types', () => {
  expect(pluginFor('text/plain;')).toBe(null);
  expect(pluginFor('text')).toBe(null);
});

test('every plugin has a viewer and a reader', () => {
  for (const [id, Plugin] of Object.entries(plugins)) {
    expect(Plugin.prototype).toBeInstanceOf(ViewerPlugin);
    expect(typeof Plugin.viewer).toBe('object');
    // The image viewer loads the file with an image element
    if (id !== 'Image') {
      expect(Plugin.prototype.reader).not.toBe(ViewerPlugin.prototype.reader);
    }
  }
});

test('ignores plugins without viewer', () => {
  plugins.Test = class extends ViewerPlugin {
    static mediaTypes = ['application/x-test'];
  };
  try {
    expect(pluginFor('application/x-test')).toBe(null);
  } finally {
    delete plugins.Test;
  }
});

test('plugins can decide with other properties of the file', () => {
  plugins.Test = class extends ViewerPlugin {
    static viewer = {};
    get show() {
      return this.data.roles?.includes('documentation');
    }
  };
  try {
    expect(pluginFor('application/pdf', { data: { roles: ['documentation'] } })).toBe('Test');
    expect(pluginFor('application/pdf', { data: { roles: ['data'] } })).toBe(null);
  } finally {
    delete plugins.Test;
  }
});

test('ignores unregistered variants of CSV and ZIP media types', () => {
  expect(pluginFor('application/csv')).toBe(null);
  expect(pluginFor('text/csv+gzip')).toBe(null);
  expect(pluginFor('application/x-zip')).toBe(null);
  expect(pluginFor('application/x-zip-compressed')).toBe(null);
});

test('ignores file extensions', () => {
  expect(pluginFor(undefined, {}, 'https://example.com/file.zip')).toBe(null);
  expect(pluginFor('application/octet-stream', {}, 'https://example.com/file.csv')).toBe(null);
  expect(pluginFor('application/octet-stream', {}, 'https://example.com/file.xlsx')).toBe(null);
});

test('requires an href', () => {
  expect(getViewer({ type: 'text/plain' }, null)).toBe(null);
});

test('doesn\'t show links in a viewer that STAC Browser opens itself', () => {
  expect(pluginFor('application/json', { asset: false, data: { rel: 'child' } })).toBe(null);
  expect(pluginFor('application/geo+json', { asset: false, data: { rel: 'item' } })).toBe(null);
  expect(pluginFor('application/json', { asset: false, data: { rel: 'related' } })).toBe(null);
  expect(pluginFor('application/json', { asset: false, data: { rel: 'describedby' } })).toBe('JSON');
  expect(pluginFor('application/schema+json', { asset: false, data: { rel: 'child' } })).toBe('JSON');
  expect(pluginFor('application/json', { data: { rel: 'child' } })).toBe('JSON');
});
