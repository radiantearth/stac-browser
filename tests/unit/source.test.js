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

// A gzip-compressed response of another origin: Content-Length is the compressed size, Content-Encoding is hidden
function compressedStore(chunks, compressedSize) {
  return {
    dispatch: () => ({
      status: 200,
      headers: new Map([['content-length', String(compressedSize)]]),
      data: new ReadableStream({
        start(controller) {
          chunks.forEach(chunk => controller.enqueue(chunk));
          controller.close();
        }
      })
    })
  };
}

test('ignores the Content-Length of other origins, which may be the compressed size', async () => {
  const source = new FileSource(compressedStore([encode('x'.repeat(50)), encode('x'.repeat(50))], 30), { href: 'https://example.com/a.txt' });
  const reader = new TextFileReader(source, { maxBytes: 50 });
  expect(await reader.open({ signal: null })).toEqual({ text: 'x'.repeat(50), bytes: 50, truncated: true });
  expect(source.size).toBe(null);
});

test('uses the Content-Length of the same origin', async () => {
  vi.stubGlobal('location', { href: 'https://example.com/browser/', origin: 'https://example.com' });
  try {
    const source = new FileSource(fakeStore(encode('x'.repeat(100))), { href: 'https://example.com/a.txt' });
    await new TextFileReader(source, { maxBytes: 50 }).open({ signal: null });
    expect(source.size).toBe(100);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('reads the charset of the response, otherwise of the asset', () => {
  const source = new FileSource(fakeStore(encode('')), { href: 'https://example.com/a.txt', type: 'text/plain; Charset="ISO-8859-1"' });
  expect(source.getCharset()).toBe('ISO-8859-1');
  source.contentType = 'text/plain; charset=windows-1252';
  expect(source.getCharset()).toBe('windows-1252');
  source.contentType = 'text/plain';
  expect(source.getCharset()).toBe('ISO-8859-1');
  source.contentType = 'text/plain; charset';
  expect(source.getCharset()).toBe('ISO-8859-1');
  expect(new FileSource(fakeStore(encode('')), { href: 'https://example.com/a.txt', type: 'text/plain' }).getCharset()).toBe(null);
});
