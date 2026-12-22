import { expect, test } from 'vitest';
import { getViewer } from '../../src/viewers/index.js';
import plugins from '../../viewers.config.js';

const pluginFor = (type, options = {}, href = 'https://example.com/file') => {
  const plugin = getViewer({ href, type, ...options.data }, options);
  return Object.keys(plugins).find(key => plugins[key] === plugin) || null;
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
  for (const plugin of Object.values(plugins)) {
    expect(typeof plugin.component).toBe('object');
    expect(typeof plugin.reader).toBe('function');
  }
});

test('ignores plugins without viewer', () => {
  plugins.Test = { mediaTypes: ['application/x-test'], reader: () => null };
  try {
    expect(getViewer({ href: 'https://example.com/file', type: 'application/x-test' })).toBe(null);
  } finally {
    delete plugins.Test;
  }
});

test('ignores file extensions', () => {
  expect(pluginFor(undefined, {}, 'https://example.com/file.md')).toBe(null);
  expect(pluginFor('application/octet-stream', {}, 'https://example.com/file.txt')).toBe(null);
});

test('requires an href', () => {
  expect(getViewer({ type: 'text/plain' })).toBe(null);
});

test('doesn\'t show links in a viewer that STAC Browser opens itself', () => {
  plugins.Test = { component: {}, mediaTypes: [/^application\/([^/]+\+)?json$/], reader: () => null };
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
