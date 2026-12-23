import { expect, test, vi } from 'vitest';
import { fakeStore } from './helpers.js';

vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

const { FileSource, RangeNotSupportedError, TextFileReader } = await import('../../src/io/source.js');

const encode = text => new TextEncoder().encode(text);

test('cancels the whole file if the server ignores a range request', async () => {
  let cancelled = false;
  const store = {
    dispatch: () => ({ status: 200, headers: new Map(), data: new ReadableStream({ cancel: () => { cancelled = true; } }) })
  };
  const source = new FileSource(store, { href: 'https://example.com/a.zip' });
  await expect(source.streamRange(0, 10, null)).rejects.toBeInstanceOf(RangeNotSupportedError);
  expect(cancelled).toBe(true);
});

async function gzip(text) {
  const stream = new Blob([encode(text)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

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

test('doesn\'t request files with a size of 0 bytes', async () => {
  const store = fakeStore(encode('not requested'));
  const data = { href: 'https://example.com/a.csv', 'file:size': 0 };
  expect(await new TextFileReader(new FileSource(store, data), { maxBytes: 1000 }).open({ signal: null })).toEqual({ text: '', bytes: 0, truncated: false });
  const source = new FileSource(store, data);
  expect(await source.getSize(null)).toBe(0);
  const parts = await source.streamInParts(1024, null, { gunzip: true });
  expect(await new Response(parts.stream).text()).toBe('');
  expect(store.requests).toEqual([]);
});

test('reads files as empty if a range from byte 0 can\'t be satisfied', async () => {
  for (const exposeSize of [true, false]) {
    const source = new FileSource(fakeStore(new Uint8Array(0), { exposeSize }), { href: 'https://example.com/a.csv' });
    // eslint-disable-next-line no-await-in-loop
    const parts = await source.streamInParts(1024, null, { gunzip: true });
    // eslint-disable-next-line no-await-in-loop
    expect(await new Response(parts.stream).text(), `exposeSize ${exposeSize}`).toBe('');
    expect(source.size).toBe(0);
  }
  const wrongSize = new FileSource(fakeStore(new Uint8Array(0), { exposeSize: false }), { href: 'https://example.com/a.csv', 'file:size': 100 });
  await expect(wrongSize.streamStart(1024, null)).rejects.toMatchObject({ response: { status: 416 } });
});

test('a byte order mark overrides the charset', async () => {
  const units = Array.from('\uFEFFZürich', char => char.charCodeAt(0));
  const files = [
    [Uint8Array.from(units.flatMap(unit => [unit >> 8, unit & 0xFF])), 'text/plain; charset=utf-16'],
    [Uint8Array.from(units.flatMap(unit => [unit & 0xFF, unit >> 8])), 'text/plain'],
    [encode('\uFEFFZürich'), 'text/plain; charset=iso-8859-1']
  ];
  for (const [bytes, type] of files) {
    const reader = new TextFileReader(new FileSource(fakeStore(bytes), { href: 'https://example.com/a.txt', type }), { maxBytes: 1000 });
    // eslint-disable-next-line no-await-in-loop
    expect((await reader.open({ signal: null })).text, type).toBe('Zürich');
  }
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

test('requests the size without asking to log in', async () => {
  const store = fakeStore(encode('x'.repeat(100)));
  expect(await new FileSource(store, { href: 'https://example.com/a.txt' }).getSize(null)).toBe(100);
  expect(store.requests).toEqual([{ method: 'HEAD', range: null, download: true, noRetry: true }]);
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

test('decompresses gzip-compressed files on request', async () => {
  const bytes = await gzip('a,b\n1,2\n');
  const source = new FileSource(fakeStore(bytes), { href: 'https://example.com/a.csv.gz' });
  const result = await source.streamInParts(1024, null, { gunzip: true });
  expect(result.gzip).toBe(true);
  expect(await new Response(result.stream).text()).toBe('a,b\n1,2\n');

  const plain = await new FileSource(fakeStore(encode('a,b')), { href: 'https://example.com/a.csv' }).streamInParts(1024, null, { gunzip: true });
  expect(plain.gzip).toBe(false);
  expect(await new Response(plain.stream).text()).toBe('a,b');

  const raw = await new FileSource(fakeStore(bytes), { href: 'https://example.com/a.csv.gz' }).streamInParts(1024, null);
  expect(raw.gzip).toBe(false);
  expect(new Uint8Array(await new Response(raw.stream).arrayBuffer())).toEqual(bytes);
});

test('peeks at the start of a stream and keeps all bytes', async () => {
  const { peekStream } = await import('../../src/io/stream.js');
  const chunks = ['ab', 'cd', 'efgh'].map(encode);
  const stream = new ReadableStream({ start(controller) { chunks.forEach(chunk => controller.enqueue(chunk)); controller.close(); } });
  const { head, stream: all } = await peekStream(stream, 3);
  expect(new TextDecoder().decode(head)).toBe('abcd');
  expect(await new Response(all).text()).toBe('abcdefgh');

  const short = await peekStream(new Blob(['xy']).stream(), 10);
  expect(new TextDecoder().decode(short.head)).toBe('xy');
  expect(await new Response(short.stream).text()).toBe('xy');
});
