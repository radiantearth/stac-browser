// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { BlobReader, TextReader, Uint8ArrayWriter, ZipReader, ZipWriter } from '@zip.js/zip.js/lib/zip-core-custom.js';
import { mountViewer } from './helpers.js';

// Avoids loading the store, which needs the configuration of STAC Browser
vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

// Files saved through StreamSaver, `write` replaces writing the chunks
const streamSaver = vi.hoisted(() => ({ files: [], write: null }));
vi.mock('streamsaver-js', () => ({
  default: {
    createWriteStream(filename, options) {
      const file = { filename, options, chunks: [] };
      streamSaver.files.push(file);
      return new WritableStream({
        write: chunk => streamSaver.write ? streamSaver.write(chunk) : file.chunks.push(chunk)
      });
    }
  }
}));
vi.mock('../../src/io/download.js', async importOriginal => ({ ...(await importOriginal()), canSaveStreams: () => true }));

const { default: ArchiveViewer } = await import('../../src/components/viewers/ArchiveViewer.vue');
const { default: Zip } = await import('../../src/viewers/ZIP.js');
const { default: ViewerPlugin } = await import('../../src/viewers/ViewerPlugin.js');

// happy-dom replaces URL, so the path is relative to the project folder
const ZIP = new Uint8Array(readFileSync('tests/fixtures/files/basic.zip'));

const names = wrapper => wrapper.findAll('tbody tr[aria-rowindex]').map(tr => tr.findAll('td')[1]?.text());
const row = (wrapper, name) => wrapper.findAll('tbody tr[aria-rowindex]').find(tr => tr.findAll('td')[1].text() === name);
const checkbox = (wrapper, name) => row(wrapper, name).get('input');
const downloadButton = wrapper => wrapper.findAll('button').find(b => b.text().startsWith('fileViewer.archive.'));

async function mountArchive(asset, storeOptions = {}) {
  const result = await mountViewer(ArchiveViewer, { plugin: Zip, bytes: ZIP, asset: { type: 'application/zip', ...asset }, storeOptions, href: 'https://stac.example/data.zip' });
  await vi.waitFor(() => expect(names(result.wrapper)).toHaveLength(4));
  return result;
}

// Mounts the archive with a store that tracks the downloads
async function mountForDownload() {
  const result = await mountArchive({ 'file:size': ZIP.length });
  const downloads = [];
  Object.assign(result.store.state, { pathPrefix: '/' });
  result.store.commit = (type, payload) => downloads.push(type === 'startDownload' ? [type, payload.href] : [type, payload]);
  return { ...result, downloads };
}

// The download was tracked and has ended
async function expectFinished(wrapper, downloads) {
  await vi.waitFor(() => expect(downloads.map(([type]) => type)).toEqual(['startDownload', 'finishDownload']));
  expect(downloads[0][1]).toBe(downloads[1][1]);
  await vi.waitFor(() => expect(wrapper.find('.progress').exists()).toBe(false));
}

describe('ArchiveViewer downloads', () => {
  beforeEach(() => {
    streamSaver.files.length = 0;
    streamSaver.write = null;
    // happy-dom doesn't set it, StreamSaver needs it for its helper page
    Object.defineProperty(window, 'origin', { value: 'https://stac.example', configurable: true });
  });

  test('saves a selected file extracted from the archive', async () => {
    const { wrapper, downloads } = await mountForDownload();
    await checkbox(wrapper, 'readme.txt').setValue(true);
    await downloadButton(wrapper).trigger('click');
    await expectFinished(wrapper, downloads);
    expect(streamSaver.files.map(file => [file.filename, file.options])).toEqual([['readme.txt', { size: 10 }]]);
    expect(await new Blob(streamSaver.files[0].chunks).text()).toBe('Hello ZIP\n');
    expect(wrapper.find('.alert-danger').exists()).toBe(false);
  });

  test('saves several selected files as new archive', async () => {
    const { wrapper, downloads } = await mountForDownload();
    await checkbox(wrapper, 'data/').setValue(true);
    await downloadButton(wrapper).trigger('click');
    await expectFinished(wrapper, downloads);
    expect(streamSaver.files.map(file => file.filename)).toEqual(['data-selection.zip']);
    const entries = await new ZipReader(new BlobReader(new Blob(streamSaver.files[0].chunks)), { useWebWorkers: false }).getEntries();
    expect(entries.map(entry => entry.filename)).toEqual(['data/lorem.txt', 'data/über.csv']);
  });

  test('shows an error if saving fails', async () => {
    const { wrapper, downloads } = await mountForDownload();
    streamSaver.write = () => {
      throw new Error('Disk full');
    };
    await checkbox(wrapper, 'readme.txt').setValue(true);
    await downloadButton(wrapper).trigger('click');
    await expectFinished(wrapper, downloads);
    expect(wrapper.get('.alert-danger').text()).toBe('Disk full');
  });

  test('stops the download on cancel without an error', async () => {
    const { wrapper, downloads } = await mountForDownload();
    // The write is still running when the download is cancelled, the download ends once it settles
    let finishWrite = null;
    streamSaver.write = () => new Promise(resolve => {
      finishWrite = resolve;
    });
    await checkbox(wrapper, 'readme.txt').setValue(true);
    await downloadButton(wrapper).trigger('click');
    await vi.waitFor(() => expect(finishWrite).not.toBeNull());
    expect(wrapper.find('.progress').exists()).toBe(true);
    await wrapper.findAll('button').find(b => b.text() === 'cancel').trigger('click');
    finishWrite();
    await expectFinished(wrapper, downloads);
    expect(wrapper.find('.alert-danger').exists()).toBe(false);
  });
});

describe('ArchiveViewer', () => {
  test('lists the entries as table by reading only the end of the archive', async () => {
    const { wrapper, store } = await mountArchive({ 'file:size': ZIP.length });
    expect(names(wrapper)).toEqual(['readme.txt', 'data/', 'data/lorem.txt', 'data/über.csv']);
    // Named on their own, as the name column can be virtualized away
    expect(wrapper.findAll('tbody input[type="checkbox"]').map(input => input.attributes('aria-label'))).toEqual(names(wrapper));
    expect(wrapper.findAll('thead th').map(th => th.text()).slice(2)).toEqual([
      'fields.Name', 'fields.Size', 'compressed', 'fields.Updated'
    ]);
    expect(row(wrapper, 'data/').findAll('td')[2].text()).toBe('');
    expect(store.requests).toEqual([{ method: 'GET', range: `bytes=0-${ZIP.length - 1}`, download: true }]);
  });

  for (const [name, storeOptions] of [['ignores', { ranges: false }], ['rejects', { failRanges: true }]]) {
    test(`shows an error if the server ${name} range requests`, async () => {
      const { wrapper } = await mountViewer(ArchiveViewer, {
        plugin: Zip, bytes: ZIP, asset: { type: 'application/zip', 'file:size': ZIP.length }, storeOptions, href: 'https://stac.example/data.zip'
      });
      await vi.waitFor(() => expect(wrapper.find('.alert-danger').exists()).toBe(true));
      expect(wrapper.find('table').exists()).toBe(false);
    });
  }

  test('selecting a folder selects the files in it', async () => {
    const { wrapper } = await mountArchive({ 'file:size': ZIP.length });
    expect(downloadButton(wrapper)).toBeUndefined();
    expect(wrapper.text()).toContain('fileViewer.archive.selectFiles');

    await checkbox(wrapper, 'data/').setValue(true);
    expect(checkbox(wrapper, 'data/lorem.txt').element.checked).toBe(true);
    expect(checkbox(wrapper, 'data/über.csv').element.checked).toBe(true);
    expect(checkbox(wrapper, 'readme.txt').element.checked).toBe(false);
    expect(downloadButton(wrapper).text()).toBe('fileViewer.archive.downloadSelectedBundle');
    expect(wrapper.text()).not.toContain('fileViewer.archive.selectFiles');

    await checkbox(wrapper, 'data/').setValue(false);
    expect(downloadButton(wrapper)).toBeUndefined();
    expect(checkbox(wrapper, 'data/lorem.txt').element.checked).toBe(false);
    await checkbox(wrapper, 'readme.txt').setValue(true);
    expect(downloadButton(wrapper).text()).toBe('fileViewer.archive.downloadSelectedFile');
  });

  test('shows long names completely and selects the files in subfolders', async () => {
    const long = `${'folder/'.repeat(60)}file.txt`;
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, level: 0 });
    for (const name of ['a/', 'a/b/', 'a/b/c.txt', 'a/d.txt', long]) {
      // eslint-disable-next-line no-await-in-loop
      await writer.add(name, name.endsWith('/') ? null : new TextReader('x'), { directory: name.endsWith('/') });
    }
    const bytes = await writer.close();
    const { wrapper } = await mountViewer(ArchiveViewer, {
      plugin: Zip, bytes, asset: { type: 'application/zip', 'file:size': bytes.length }, href: 'https://stac.example/data.zip'
    });
    await vi.waitFor(() => expect(names(wrapper)).toHaveLength(5));
    expect(names(wrapper)[4]).toBe(long);

    await checkbox(wrapper, 'a/b/').setValue(true);
    expect(checkbox(wrapper, 'a/b/c.txt').element.checked).toBe(true);
    expect(checkbox(wrapper, 'a/d.txt').element.checked).toBe(false);
    await checkbox(wrapper, 'a/').setValue(true);
    expect(checkbox(wrapper, 'a/d.txt').element.checked).toBe(true);
    expect(checkbox(wrapper, 'a/b/').element.checked).toBe(true);
  });

  test('filters the entries by name and selects all listed files', async () => {
    const { wrapper } = await mountArchive({ 'file:size': ZIP.length });
    await wrapper.get('input[type="search"]').setValue('.TXT');
    await vi.waitFor(() => expect(names(wrapper)).toEqual(['readme.txt', 'data/lorem.txt']));
    await wrapper.get('thead input[type="checkbox"]').setValue(true);
    await wrapper.get('input[type="search"]').setValue('');
    await vi.waitFor(() => expect(names(wrapper)).toHaveLength(4));
    expect(checkbox(wrapper, 'readme.txt').element.checked).toBe(true);
    expect(checkbox(wrapper, 'data/lorem.txt').element.checked).toBe(true);
    expect(checkbox(wrapper, 'data/über.csv').element.checked).toBe(false);
  });
});

describe('ZIP reader', () => {
  test('extracts entries and bundles several entries as new archive', async () => {
    const { fakeStore } = await import('./helpers.js');
    const { FileSource } = await import('../../src/io/source.js');
    const { default: createReader } = await import('../../src/viewers/readers/ZIP.js');
    const limits = { maxWholeFileBytes: 1024 };
    const reader = createReader(new FileSource(fakeStore(ZIP), { href: 'https://stac.example/data.zip', 'file:size': ZIP.length }), { limits });
    const { entries } = await reader.open({ signal: null });
    expect(reader.canDownload(entries[1])).toBe(false);
    expect(reader.canExtract(entries[0])).toBe(true);

    const file = await reader.extract(entries[0], null);
    expect(file.size).toBe(10);
    expect(await new Response(file.stream).text()).toBe('Hello ZIP\n');

    const bundle = await reader.bundle([entries[0], entries[3]], null);
    const copy = new Uint8Array(await new Response(bundle.stream).arrayBuffer());
    expect(bundle.size).toBe(copy.length);
    const listing = await createReader(new FileSource(fakeStore(copy), { href: 'https://stac.example/copy.zip' }), { limits }).open({ signal: null });
    expect(listing.entries.map(entry => entry.name)).toEqual(['readme.txt', 'data/über.csv']);
    expect(reader.bundleExtension).toBe('zip');
  });
});

describe('ArchiveViewer with readers of other formats', () => {
  const entry = (name, size) => ({ name, size, modified: new Date(0), isDirectory: name.endsWith('/'), encrypted: false });
  const ENTRIES = [entry('dir/', 0), entry('dir/a.txt', 1), entry('dir/b.txt', 2)];

  // A format without compressed sizes, the reader implements only the given methods
  function mountReader(methods, listing = {}, entries = ENTRIES) {
    class Archive extends ViewerPlugin {
      static mediaTypes = ['application/x-tar'];
      static viewer = null;
      reader() {
        return () => ({ open: () => Promise.resolve({ entries: entries.map(e => ({ ...e })), ...listing }), close() {}, ...methods });
      }
    }
    return mountViewer(ArchiveViewer, { plugin: Archive, bytes: new Uint8Array(4), asset: { type: 'application/x-tar' }, href: 'https://stac.example/data.tar' });
  }

  test('without bundle(), only one file can be selected and the folder can\'t be selected', async () => {
    const { wrapper } = await mountReader({ extract: () => Promise.resolve({ stream: new Blob(['a']).stream(), size: 1 }) });
    await vi.waitFor(() => expect(names(wrapper)).toHaveLength(3));
    expect(wrapper.find('thead input[type="checkbox"]').exists()).toBe(false);
    expect(wrapper.findAll('thead th').map(th => th.text())).not.toContain('compressed');
    expect(checkbox(wrapper, 'dir/').attributes('disabled')).toBeDefined();
    await checkbox(wrapper, 'dir/a.txt').setValue(true);
    await checkbox(wrapper, 'dir/b.txt').setValue(true);
    expect(checkbox(wrapper, 'dir/a.txt').element.checked).toBe(false);
    expect(downloadButton(wrapper).text()).toBe('fileViewer.archive.downloadSelectedFile');
  });

  test('without extract() and bundle(), the files can\'t be selected, and an incomplete list is noted', async () => {
    const { wrapper } = await mountReader({}, { truncated: true, bytes: 4 });
    await vi.waitFor(() => expect(names(wrapper)).toHaveLength(3));
    expect(wrapper.find('tbody input[type="checkbox"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('fileViewer.archive.selectFiles');
    expect(wrapper.find('.alert-info').exists()).toBe(true);
  });

  test('selects the files of folders also for very deeply nested names', async () => {
    const deep = `d/${'x/'.repeat(30000)}f.txt`;
    const entries = [{ ...entry('d', 0), isDirectory: true }, entry('d/x/', 0), entry(deep, 1), entry('e/g.txt', 1)];
    const bundle = () => Promise.resolve({ stream: new Blob(['x']).stream(), size: 1 });
    const { wrapper } = await mountReader({ bundleMediaType: 'application/zip', bundleExtension: 'zip', bundle }, {}, entries);
    await vi.waitFor(() => expect(names(wrapper)).toHaveLength(4));
    await checkbox(wrapper, 'd').setValue(true);
    expect(checkbox(wrapper, deep).element.checked).toBe(true);
    expect(checkbox(wrapper, 'd/x/').element.checked).toBe(true);
    expect(checkbox(wrapper, 'e/g.txt').element.checked).toBe(false);
  });

  test('without extract(), single files are downloaded as new archive', async () => {
    const { wrapper } = await mountReader({ bundleMediaType: 'application/x-tar', bundleExtension: 'tar', bundle: () => Promise.resolve({ stream: new Blob(['x']).stream(), size: 1 }) });
    await vi.waitFor(() => expect(names(wrapper)).toHaveLength(3));
    await checkbox(wrapper, 'dir/a.txt').setValue(true);
    expect(downloadButton(wrapper).text()).toBe('fileViewer.archive.downloadSelectedBundle');
  });
});
