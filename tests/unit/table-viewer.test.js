// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { flushPromises } from '@vue/test-utils';
import I18N from '@radiantearth/stac-fields/I18N';
import { fakeStore, mountViewer } from './helpers.js';
import limits from '../../src/limits.js';

// Avoids loading the store, which needs the configuration of STAC Browser
vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

const workers = [];

// Runs the code of the worker in the test instead of a worker
vi.mock('../../src/formats/xlsxClient.js', async importOriginal => {
  const original = await importOriginal();
  const { createHandler } = await import('../../src/formats/xlsx.js');
  class XlsxClient extends original.XlsxClient {
    constructor() {
      const handle = createHandler();
      const worker = {
        terminated: false,
        postMessage(data) {
          handle(data).then(response => this.onmessage({ data: response }));
        },
        terminate() {
          this.terminated = true;
        }
      };
      workers.push(worker);
      super(worker);
    }
  }
  return { ...original, XlsxClient };
});

const { default: TableViewer } = await import('../../src/components/viewers/TableViewer.vue');
const { default: Csv } = await import('../../src/viewers/CSV.js');
const { default: Xlsx } = await import('../../src/viewers/XLSX.js');
const { default: createCsvReader } = await import('../../src/viewers/readers/CSV.js');
const { FileSource } = await import('../../src/io/source.js');

// happy-dom replaces URL, so the path is relative to the project folder
const XLSX = new Uint8Array(readFileSync('tests/fixtures/files/basic.xlsx'));
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const headers = wrapper => wrapper.findAll('thead th').slice(1).map(th => th.text());
const cells = wrapper => wrapper.findAll('tbody tr[aria-rowindex]').map(row => row.findAll('td').map(td => td.text()));
const select = (wrapper, label) => wrapper.findAll('label').find(l => l.text().startsWith(label)).get('select');

const mountXlsx = asset => mountViewer(TableViewer, { plugin: Xlsx, bytes: XLSX, asset: { type: XLSX_TYPE, ...asset }, href: 'https://stac.example/data.xlsx' });
const mountCsv = (text, asset = {}) => mountViewer(TableViewer, {
  plugin: Csv, bytes: new TextEncoder().encode(text), asset: { type: 'text/csv', ...asset }, href: 'https://stac.example/data.csv'
});

describe('TableViewer with CSV', () => {
  test('shows the rows, detects the delimiter and requests only the first part', async () => {
    const { wrapper, store } = await mountCsv('id;name\n1;"Doe; John"\n2;Jane\n');
    await vi.waitFor(() => expect(cells(wrapper)).toHaveLength(2));
    expect(headers(wrapper)).toEqual(['id', 'name']);
    expect(cells(wrapper)[0]).toEqual(['1', 'Doe; John']);
    expect(select(wrapper, 'fileViewer.table.options.delimiter.label').element.value).toBe(';');
    expect(store.requests.map(r => r.range)).toEqual(['bytes=0-1048575']);
  });

  test('switches the header row and the delimiter, which keeps the header setting', async () => {
    const { wrapper } = await mountCsv('a,b;c\n1,2;3\n');
    await vi.waitFor(() => expect(cells(wrapper)).toHaveLength(1));
    expect(headers(wrapper)).toEqual(['a', 'b;c']);

    await wrapper.get('input[type="checkbox"]').setValue(false);
    await flushPromises();
    expect(cells(wrapper)).toEqual([['a', 'b;c'], ['1', '2;3']]);

    await select(wrapper, 'fileViewer.table.options.delimiter.label').setValue(';');
    await vi.waitFor(() => expect(cells(wrapper)).toEqual([['a,b', 'c'], ['1,2', '3']]));
    expect(wrapper.get('input[type="checkbox"]').element.checked).toBe(false);
  });

  test('uses tabs for TSV files and decompresses gzip-compressed files', async () => {
    const stream = new Blob([new TextEncoder().encode('x\ty\n1\t2\n')]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const { wrapper } = await mountViewer(TableViewer, { plugin: Csv, bytes, asset: { type: 'text/tab-separated-values' } });
    await vi.waitFor(() => expect(cells(wrapper)).toEqual([['1', '2']]));
    expect(headers(wrapper)).toEqual(['x', 'y']);
  });

  test('requests nothing if closed while the reader loads', async () => {
    const { wrapper, store } = await mountCsv('a,b\n1,2\n');
    wrapper.unmount();
    await new Promise(resolve => {
      setTimeout(resolve, 50);
    });
    expect(store.requests).toEqual([]);
  });

  test('removes the abort listener when the delimiter changes or the reader closes', async () => {
    const { signal } = new AbortController();
    const listeners = new Set();
    const add = signal.addEventListener.bind(signal);
    const remove = signal.removeEventListener.bind(signal);
    signal.addEventListener = (type, listener, options) => {
      listeners.add(listener);
      add(type, listener, options);
    };
    signal.removeEventListener = (type, listener) => {
      listeners.delete(listener);
      remove(type, listener);
    };
    const source = new FileSource(fakeStore(new TextEncoder().encode('a,b;c\n1,2;3\n')), { href: 'https://stac.example/data.csv', type: 'text/csv' });
    const reader = createCsvReader(source, { limits });
    await reader.open({ signal });
    await reader.setOption('delimiter', ';', signal);
    await reader.setOption('delimiter', ',', signal);
    expect(listeners.size).toBe(1);
    reader.close();
    expect(listeners.size).toBe(0);
  });

  test('shows a note in the table for files without rows', async () => {
    const { wrapper } = await mountCsv('id,name\n');
    await vi.waitFor(() => expect(wrapper.find('tbody .empty-row').exists()).toBe(true));
    expect(headers(wrapper)).toEqual(['id', 'name']);
    expect(wrapper.get('tbody .empty-row').text()).toBe('fileViewer.empty');
  });

  test('shows only a note for empty files', async () => {
    const { wrapper } = await mountCsv('');
    await vi.waitFor(() => expect(wrapper.find('.file-viewer-empty').exists()).toBe(true));
    expect(wrapper.find('table').exists()).toBe(false);
  });

  test('notes cut off columns in the info box', async () => {
    const row = Array.from({ length: 600 }, (_, i) => `c${i}`).join(',');
    const { wrapper } = await mountCsv(`${row}\n${row}\n`);
    await vi.waitFor(() => expect(wrapper.find('.alert-info').exists()).toBe(true));
    expect(wrapper.get('.alert-info').text()).toContain('fileViewer.table.truncatedColumns');
  });

  test('filters the loaded rows', async () => {
    const { wrapper } = await mountCsv('id,name\n1,Alpha\n2,Beta\n3,alphabet\n');
    await vi.waitFor(() => expect(cells(wrapper)).toHaveLength(3));
    await wrapper.get('input[type="search"]').setValue('ALPHA');
    await vi.waitFor(() => expect(cells(wrapper)).toEqual([['1', 'Alpha'], ['3', 'alphabet']]));
    await wrapper.get('input[type="search"]').setValue('');
    await vi.waitFor(() => expect(cells(wrapper)).toHaveLength(3));
  });
});

describe('TableViewer with XLSX', () => {
  beforeAll(() => I18N.setLocales(['en-US']));
  afterAll(() => I18N.setLocales([]));

  test('keeps the sheet selection for empty sheets', async () => {
    const bytes = new Uint8Array(readFileSync('tests/fixtures/files/empty-sheet.xlsx'));
    const { wrapper } = await mountViewer(TableViewer, { plugin: Xlsx, bytes, asset: { type: XLSX_TYPE }, href: 'https://stac.example/data.xlsx' });
    await vi.waitFor(() => expect(wrapper.text()).toContain('fileViewer.table.emptySheet'));
    expect(wrapper.find('.file-viewer-empty').exists()).toBe(false);
    expect(wrapper.find('table').exists()).toBe(false);
    await select(wrapper, 'fileViewer.table.sheet').setValue('1');
    await vi.waitFor(() => expect(headers(wrapper)).toEqual(['id', 'name', 'date', 'time', 'active', 'value', 'double']));
  });

  test('shows the sheets as table', async () => {
    const { wrapper, store } = await mountXlsx({ 'file:size': XLSX.length });
    await vi.waitFor(() => expect(cells(wrapper)).not.toHaveLength(0));
    expect(store.requests).toEqual([{ method: 'GET', range: null, download: true }]);
    expect(select(wrapper, 'fileViewer.table.sheet').findAll('option').map(option => option.text())).toEqual(['Data', 'Notes']);
    expect(headers(wrapper)).toEqual(['id', 'name', 'date', 'time', 'active', 'value', 'double']);
    expect(cells(wrapper)[0]).toEqual(['1', '<b>bold</b>', '1/1/2024', '12:00:00 PM', '✔️', '3.5', '7']);
    expect(wrapper.find('tbody b').exists()).toBe(false);

    await wrapper.get('input[type="checkbox"]').setValue(false);
    await flushPromises();
    expect(headers(wrapper)[0]).toBe('table.column');
    expect(cells(wrapper)[0][0]).toBe('id');

    await select(wrapper, 'fileViewer.table.sheet').setValue('1');
    await vi.waitFor(() => expect(cells(wrapper)).toEqual([['Formulas show the stored values']]));
    expect(headers(wrapper)).toEqual(['Note']);
  });

  test('stops the worker when closed', async () => {
    workers.length = 0;
    const { wrapper } = await mountXlsx();
    await vi.waitFor(() => expect(cells(wrapper)).not.toHaveLength(0));
    wrapper.unmount();
    expect(workers[0].terminated).toBe(true);
  });

  test('refuses files that are too large', async () => {
    const { wrapper, store } = await mountXlsx({ 'file:size': 3 * 1024 * 1024 });
    await vi.waitFor(() => expect(wrapper.find('.alert-danger').exists()).toBe(true));
    expect(store.requests).toEqual([]);
    expect(wrapper.find('table').exists()).toBe(false);
  });
});
