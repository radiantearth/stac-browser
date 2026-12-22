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
  expect(pluginFor('text/markdown')).toBe('Markdown');
  expect(pluginFor('text/plain; charset=utf-8')).toBe('Text');
  expect(pluginFor('Text/Plain')).toBe('Text');
  expect(pluginFor('Text/Plain; Charset="UTF-8"')).toBe('Text');
});

test('ignores invalid media types', () => {
  expect(pluginFor('text/plain;')).toBe(null);
  expect(pluginFor('text')).toBe(null);
});

test('every plugin has a viewer and a reader', () => {
  for (const Plugin of Object.values(plugins)) {
    expect(Plugin.prototype).toBeInstanceOf(ViewerPlugin);
    expect(typeof Plugin.viewer).toBe('object');
    expect(Plugin.prototype.reader).not.toBe(ViewerPlugin.prototype.reader);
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

test('ignores file extensions', () => {
  expect(pluginFor(undefined, {}, 'https://example.com/file.md')).toBe(null);
  expect(pluginFor('application/octet-stream', {}, 'https://example.com/file.txt')).toBe(null);
});

test('requires an href', () => {
  expect(getViewer({ type: 'text/plain' }, null)).toBe(null);
});

test('doesn\'t show links in a viewer that STAC Browser opens itself', () => {
  plugins.Test = class extends ViewerPlugin {
    static mediaTypes = [/^application\/([^/]+\+)?json$/];
    static viewer = {};
  };
  try {
    expect(pluginFor('application/json', { asset: false, data: { rel: 'child' } })).toBe(null);
    expect(pluginFor('application/geo+json', { asset: false, data: { rel: 'item' } })).toBe(null);
    expect(pluginFor('application/json', { asset: false, data: { rel: 'related' } })).toBe(null);
    expect(pluginFor('application/json', { asset: false, data: { rel: 'describedby' } })).toBe('Test');
    expect(pluginFor('application/schema+json', { asset: false, data: { rel: 'child' } })).toBe('Test');
    expect(pluginFor('application/json', { data: { rel: 'child' } })).toBe('Test');
  } finally {
    delete plugins.Test;
  }
});
