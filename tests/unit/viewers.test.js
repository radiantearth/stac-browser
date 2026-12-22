import { expect, test } from 'vitest';
import { getViewer, getViewerComponent } from '../../src/viewers/index.js';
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

test('every plugin belongs to a group with a viewer', () => {
  const groups = Object.values(plugins).map(plugin => plugin.group);
  expect(new Set(groups)).toEqual(new Set(['text']));
  for (const plugin of Object.values(plugins)) {
    expect(typeof getViewerComponent(plugin)).toBe('function');
    expect(typeof plugin.reader).toBe('function');
  }
});

test('ignores plugins of unknown groups', () => {
  plugins.Test = { group: 'unknown', mediaTypes: ['application/x-test'], reader: () => null };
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
  plugins.Test = { group: 'text', mediaTypes: [/^application\/([^/]+\+)?json$/], reader: () => null };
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
