import { expect, test, vi } from 'vitest';
import { fakeStore } from './helpers.js';

vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

const { FileSource, TextFileReader } = await import('../../src/viewers/source.js');

const encode = text => new TextEncoder().encode(text);

test('reads text with a single request', async () => {
  const text = 'ä'.repeat(50);
  const store = fakeStore(encode(text));
  const reader = new TextFileReader(new FileSource(store, { href: 'https://example.com/a.txt' }), { maxBytes: 1000 });
  expect(await reader.open({ signal: null })).toEqual({ text, bytes: 100, truncated: false });
  expect(store.requests.map(r => r.range)).toEqual([null]);
});

test('stops at the limit', async () => {
  const store = fakeStore(encode('x'.repeat(100)));
  const reader = new TextFileReader(new FileSource(store, { href: 'https://example.com/a.txt' }), { maxBytes: 50 });
  expect(await reader.open({ signal: null })).toEqual({ text: 'x'.repeat(50), bytes: 50, truncated: true });
});
