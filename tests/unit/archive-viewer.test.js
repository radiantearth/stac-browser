// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/lib/zip-core-custom.js';
import { mountViewer } from './helpers.js';

// Avoids loading the store, which needs the configuration of STAC Browser
vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

const { default: ArchiveViewer } = await import('../../src/components/viewers/ArchiveViewer.vue');
const { default: Zip } = await import('../../src/viewers/ZIP.js');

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

describe('ArchiveViewer', () => {
  test('lists the entries as table by reading only the end of the archive', async () => {
    const { wrapper, store } = await mountArchive({ 'file:size': ZIP.length });
    expect(names(wrapper)).toEqual(['readme.txt', 'data/', 'data/lorem.txt', 'data/über.csv']);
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
    expect(downloadButton(wrapper).text()).toBe('fileViewer.archive.selectFiles');
    expect(downloadButton(wrapper).attributes('disabled')).toBeDefined();

    await checkbox(wrapper, 'data/').setValue(true);
    expect(checkbox(wrapper, 'data/lorem.txt').element.checked).toBe(true);
    expect(checkbox(wrapper, 'data/über.csv').element.checked).toBe(true);
    expect(checkbox(wrapper, 'readme.txt').element.checked).toBe(false);
    expect(downloadButton(wrapper).text()).toBe('fileViewer.archive.downloadSelectedBundle');

    await checkbox(wrapper, 'data/').setValue(false);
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
