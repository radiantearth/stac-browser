import { expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { configure, TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/lib/zip-core-custom.js';
import { fakeStore } from './helpers.js';

vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

const { FileSource } = await import('../../src/io/source.js');
const { default: createReader } = await import('../../src/viewers/readers/ZIP.js');

const fixture = name => new Uint8Array(readFileSync(new URL(`../fixtures/files/${name}`, import.meta.url)));

const LOREM = 'Lorem ipsum dolor sit amet. '.repeat(40);
const MB = 1024 * 1024;

async function openZip(bytes, { asset = { 'file:size': bytes.length }, maxBytes = 20 * MB, ...storeOptions } = {}) {
  const store = fakeStore(bytes, storeOptions);
  const source = new FileSource(store, { href: 'https://stac.example/data.zip', ...asset });
  const reader = createReader(source, { limits: { maxWholeFileBytes: maxBytes } });
  const listing = await reader.open({ signal: null });
  return { reader, store, source, ...listing };
}

async function extract(reader, entry) {
  const { stream } = await reader.extract(entry, null);
  return new Response(stream).text();
}

// Creates an archive with stored files
async function createZip(files, options = {}) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, level: 0, ...options });
  for (const [name, text, fileOptions] of files) {
    // eslint-disable-next-line no-await-in-loop
    await writer.add(name, new TextReader(text), fileOptions);
  }
  return writer.close();
}

// The central directory is larger than the part at the end of the archive that is requested first
function largeArchive() {
  const files = Array.from({ length: 1000 }, (_, i) => [`${'folder/'.repeat(10)}file-${i}.txt`, '']);
  return createZip([['first.txt', LOREM], ...files]);
}

const EXPECTED = [
  { name: 'readme.txt', size: 10, method: 0, isDirectory: false },
  { name: 'data/', size: 0, method: 0, isDirectory: true },
  { name: 'data/lorem.txt', size: 1120, method: 8, isDirectory: false },
  { name: 'data/über.csv', size: 8, method: 8, isDirectory: false }
];

for (const file of ['basic.zip', 'descriptor.zip']) {
  test(`lists the entries of ${file}`, async () => {
    const { entries } = await openZip(fixture(file));
    expect(entries.map(({ name, size, method, isDirectory }) => ({ name, size, method, isDirectory }))).toEqual(EXPECTED);
    const modified = entries[0].modified;
    expect([modified.getFullYear(), modified.getMonth(), modified.getDate(), modified.getHours(), modified.getMinutes(), modified.getSeconds()]).toEqual([2024, 4, 17, 13, 45, 30]);
  });

  test(`extracts stored and deflated entries of ${file}`, async () => {
    const { reader, entries } = await openZip(fixture(file));
    expect(await extract(reader, entries[0])).toBe('Hello ZIP\n');
    expect(await extract(reader, entries[2])).toBe(LOREM);
    expect(await extract(reader, entries[3])).toBe('a,b\n1,2\n');
  });

  test(`lists the entries of ${file} without knowing its size in advance`, async () => {
    const { entries, store } = await openZip(fixture(file), { asset: {} });
    expect(entries.map(e => e.name)).toEqual(EXPECTED.map(e => e.name));
    expect(store.requests.map(r => r.method)).toEqual(['HEAD', 'GET']);
  });
}

test('reads only the end of the archive to list the entries', async () => {
  const bytes = fixture('basic.zip');
  const { store, comment } = await openZip(bytes);
  expect(store.requests).toEqual([{ method: 'GET', range: `bytes=0-${bytes.length - 1}`, download: true }]);
  expect(comment).toBe('Test archive');
});

test('reads the central directory with an extra request if it is not in the end of the archive', async () => {
  const { entries, store } = await openZip(await largeArchive());
  expect(entries).toHaveLength(1001);
  expect(store.requests).toHaveLength(2);
});

test('rejects central directories that are too large', async () => {
  const bytes = await largeArchive();
  await expect(openZip(bytes, { maxBytes: 100 * 1024 })).rejects.toMatchObject({ code: 'tooLarge' });
});

test('requests the local header and the data of an entry once', async () => {
  const { reader, entries, store } = await openZip(await largeArchive());
  const before = store.requests.length;
  expect(await extract(reader, entries[0])).toBe(LOREM);
  expect(store.requests.length - before).toBe(2);
});

test('requests the entries with the signal of the download, not of the listing', async () => {
  const { reader, entries, source } = await openZip(await largeArchive());
  const streamRange = vi.spyOn(source, 'streamRange');
  for (const download of [signal => reader.extract(entries[0], signal), signal => reader.bundle([entries[0]], signal)]) {
    streamRange.mockClear();
    const { signal } = new AbortController();
    // eslint-disable-next-line no-await-in-loop
    const { stream } = await download(signal);
    // eslint-disable-next-line no-await-in-loop
    await new Response(stream).arrayBuffer();
    expect(streamRange.mock.calls.length).toBeGreaterThan(0);
    expect(streamRange.mock.calls.every(call => call[2] === signal)).toBe(true);
  }
});

test('lists and extracts the entries if the server doesn\'t provide the size', async () => {
  const bytes = await largeArchive();
  const { reader, entries, store } = await openZip(bytes, { asset: {}, exposeSize: false });
  expect(entries).toHaveLength(1001);
  expect(store.requests.map(r => r.range)).toEqual([null, `bytes=-${22 + 0xffff + 20 + 56}`, expect.stringMatching(/^bytes=\d+-\d+$/)]);
  expect(await extract(reader, entries[0])).toBe(LOREM);
});

test('lists ZIP64 archives if the server doesn\'t provide the size', async () => {
  const bytes = await createZip([['readme.txt', 'Hello ZIP\n'], ['data/lorem.txt', LOREM]], { zip64: true, level: 6 });
  const { reader, entries } = await openZip(bytes, { asset: {}, exposeSize: false });
  expect(entries.map(e => e.name)).toEqual(['readme.txt', 'data/lorem.txt']);
  expect(await extract(reader, entries[1])).toBe(LOREM);
});

test('lists ZIP64 archives that only need ZIP64 for the number of entries if the server doesn\'t provide the size', async () => {
  const bytes = await createZip([['readme.txt', 'Hello ZIP\n'], ['data/lorem.txt', LOREM]], { zip64: true, level: 6 });
  // The end of central directory record gets the real size and offset of the central directory from the ZIP64 record
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  const record = Number(dv.getBigUint64(end - 20 + 8, true));
  dv.setUint32(end + 12, Number(dv.getBigUint64(record + 40, true)), true);
  dv.setUint32(end + 16, Number(dv.getBigUint64(record + 48, true)), true);
  dv.setUint16(end + 8, 0xffff, true);
  dv.setUint16(end + 10, 0xffff, true);
  const { reader, entries } = await openZip(bytes, { asset: {}, exposeSize: false });
  expect(entries.map(e => e.name)).toEqual(['readme.txt', 'data/lorem.txt']);
  expect(await extract(reader, entries[1])).toBe(LOREM);
});

test('rejects archives if the server doesn\'t support range requests', async () => {
  await expect(openZip(fixture('basic.zip'), { asset: {}, ranges: false })).rejects.toMatchObject({ code: 'rangesUnsupported' });
});

// Like archives created on the fly, e.g. by the Zipper service of the Copernicus Data Space Ecosystem
test('rejects archives if the server answers range requests with 416', async () => {
  const bytes = fixture('basic.zip');
  const store = {
    dispatch: (action, { link }) => {
      if (link.headers?.Range) {
        const data = new Blob([JSON.stringify({ message: 'Range requests are not supported for multi-object downloads' })]).stream();
        throw Object.assign(new Error('Request failed with status code 416'), { isAxiosError: true, response: { status: 416, headers: new Map(), data } });
      }
      return { status: 200, headers: new Map(), data: new Blob([bytes]).stream() };
    }
  };
  const reader = createReader(new FileSource(store, { href: 'https://stac.example/data.zip', 'file:size': bytes.length }), { limits: { maxWholeFileBytes: MB } });
  await expect(reader.open({ signal: null })).rejects.toMatchObject({ code: 'rangesUnsupported' });
});

test('handles data prepended to the archive', async () => {
  const zip = fixture('basic.zip');
  const bytes = new Uint8Array(100 + zip.length);
  bytes.fill(0x20, 0, 100);
  bytes.set(zip, 100);
  for (const options of [{}, { asset: {}, exposeSize: false }]) {
    // eslint-disable-next-line no-await-in-loop
    const { reader, entries } = await openZip(bytes, options);
    // eslint-disable-next-line no-await-in-loop
    expect(await extract(reader, entries[2])).toBe(LOREM);
  }
});

test('rejects archives if the size in the metadata is wrong', async () => {
  const bytes = fixture('basic.zip');
  await expect(openZip(bytes, { asset: { 'file:size': bytes.length - 100 } })).rejects.toMatchObject({ code: 'invalid' });
});

test('rejects files that are no ZIP archives', async () => {
  await expect(openZip(new TextEncoder().encode('no zip'.repeat(10)))).rejects.toMatchObject({ code: 'invalid' });
});

test('decodes file names as UTF-8 or CP437', async () => {
  const bytes = await createZip([['cp437.txt', 'a'], ['utf8-ü.txt', 'b']], {
    useUnicodeFileNames: false,
    encodeText: text => text === 'cp437.txt' ? new Uint8Array([0x81, ...new TextEncoder().encode('ber.txt')]) : undefined
  });
  const { entries } = await openZip(bytes);
  expect(entries.map(e => e.name)).toEqual(['über.txt', 'utf8-ü.txt']);
});

test('detects corrupted contents through the checksum', async () => {
  const bytes = fixture('basic.zip');
  bytes[new TextDecoder('latin1').decode(bytes).indexOf('Hello ZIP')] ^= 0xff;
  const { reader, entries } = await openZip(bytes);
  await expect(extract(reader, entries[0])).rejects.toMatchObject({ code: 'invalid' });
});

test('flags encrypted entries, which can\'t be downloaded', async () => {
  const bytes = await createZip([['secret.txt', 'secret']], { password: 'password' });
  const { reader, entries } = await openZip(bytes);
  expect(entries[0].encrypted).toBe(true);
  expect(reader.canDownload(entries[0])).toBe(false);
  expect(reader.canExtract(entries[0])).toBe(false);
});

test('supports only stored and deflated entries for extraction', async () => {
  const { reader } = await openZip(fixture('basic.zip'));
  expect(reader.canExtract({ method: 0 })).toBe(true);
  expect(reader.canExtract({ method: 8 })).toBe(true);
  expect(reader.canExtract({ method: 12 })).toBe(false);
  expect(reader.canExtract({ method: 8, encrypted: true })).toBe(false);
  expect(reader.canExtract({ method: 0, isDirectory: true })).toBe(false);
  expect(reader.canDownload({ method: 12 })).toBe(true);
});

test('creates a new archive from selected entries', async () => {
  const { reader, entries } = await openZip(fixture('basic.zip'));
  const { stream, size } = await reader.bundle([entries[1], entries[2], entries[3]], null);
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  expect(size).toBe(bytes.length);

  const copy = await openZip(bytes);
  expect(copy.entries.map(e => e.name)).toEqual(['data/lorem.txt', 'data/über.csv']);
  expect(copy.entries.map(e => [e.method, e.compressedSize])).toEqual([[8, entries[2].compressedSize], [8, entries[3].compressedSize]]);
  expect(await extract(copy.reader, copy.entries[0])).toBe(LOREM);
  expect(await extract(copy.reader, copy.entries[1])).toBe('a,b\n1,2\n');
  expect(copy.entries[0].modified).toEqual(entries[2].modified);
});

test('lists, extracts and copies ZIP64 entries', async () => {
  const bytes = await createZip([['readme.txt', 'Hello ZIP\n'], ['data/lorem.txt', LOREM]], { zip64: true, level: 6 });
  const { reader, entries } = await openZip(bytes);
  expect(entries.map(e => [e.name, e.size, e.method])).toEqual([['readme.txt', 10, 8], ['data/lorem.txt', 1120, 8]]);
  expect(await extract(reader, entries[1])).toBe(LOREM);
  const { stream, size } = await reader.bundle([entries[1]], null);
  const copied = new Uint8Array(await new Response(stream).arrayBuffer());
  expect(size).toBe(copied.length);
  const copy = await openZip(copied);
  expect(await extract(copy.reader, copy.entries[0])).toBe(LOREM);
});

// Archives written by zip.js have data descriptors and extended timestamps, which the new archive doesn't keep
test('knows the size of a new archive in advance, also with entry comments', async () => {
  const files = [['a.txt', 'Hello'], ['b/ü.txt', LOREM, { comment: 'Comment' }]];
  const { reader, entries } = await openZip(await createZip(files, { level: 6 }));
  const { stream, size } = await reader.bundle(entries, null);
  expect(size).toBe((await new Response(stream).arrayBuffer()).byteLength);
});

test('doesn\'t know the size of a new archive with files that need ZIP64', async () => {
  const { reader, entries } = await openZip(fixture('basic.zip'));
  const { stream, size } = await reader.bundle([{ ...entries[0], size: 0xffffffff }], null);
  stream.cancel().catch(() => {});
  expect(size).toBeNull();
});

// zip.js has as many codec slots as CPU cores, entries must not need two of them at once or keep them after a download
test('extracts and bundles entries repeatedly with one codec slot, also after a cancelled download', async () => {
  configure({ maxWorkers: 1 });
  try {
    const { reader, entries } = await openZip(fixture('basic.zip'));
    const cancelled = await reader.bundle([entries[2]], null);
    await cancelled.stream.cancel();
    for (let i = 0; i < 3; i++) {
      // eslint-disable-next-line no-await-in-loop
      const { stream } = await reader.bundle([entries[0], entries[2]], null);
      // eslint-disable-next-line no-await-in-loop
      const copy = await openZip(new Uint8Array(await new Response(stream).arrayBuffer()));
      expect(copy.entries.map(e => e.name)).toEqual(['readme.txt', 'data/lorem.txt']);
      // eslint-disable-next-line no-await-in-loop
      expect(await extract(copy.reader, copy.entries[1])).toBe(LOREM);
    }
  } finally {
    configure({ maxWorkers: navigator.hardwareConcurrency || 2 });
  }
});

test('reads the data of bundled entries behind the local header', async () => {
  const bytes = await createZip([['a.txt', 'Hello', { extraField: new Map([[0xcafe, new Uint8Array(100)]]) }]]);
  expect(new DataView(bytes.buffer, bytes.byteOffset).getUint16(28, true)).toBeGreaterThanOrEqual(104);
  const { reader, entries } = await openZip(bytes);
  const { stream } = await reader.bundle(entries, null);
  const copy = await openZip(new Uint8Array(await new Response(stream).arrayBuffer()));
  expect(await extract(copy.reader, copy.entries[0])).toBe('Hello');
});

// zip.js 2.27.0 only reads the ZIP64 end records if a value in the end of central directory record is at its maximum
test('rejects ZIP64 end records that the end of central directory record does not refer to', async () => {
  await expect(openZip(fixture('zip64.zip'))).rejects.toMatchObject({ code: 'invalid' });
});
