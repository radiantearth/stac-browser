// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import VirtualTable from '../../src/components/VirtualTable.vue';
import DataTable from '../../src/components/viewers/DataTable.vue';
import { DelimitedTextProvider } from '../../src/formats/csv.js';
import { ArrayTableProvider, FilteredTableProvider } from '../../src/tables/TableProvider.js';

const mocks = {
  $t: (key, params) => `${key}${params ? JSON.stringify(params) : ''}`,
  $n: n => String(n),
  $store: { state: {} }
};

async function csvProvider(text) {
  const provider = new DelimitedTextProvider({ openStream: () => new Blob([text]).stream() });
  await provider.open();
  return provider;
}

async function mountTable(provider) {
  const wrapper = mount(VirtualTable, { props: { provider, label: 'data.csv' }, global: { mocks } });
  await flushPromises();
  return wrapper;
}

const cells = wrapper => wrapper.findAll('tbody tr[aria-rowindex]').map(row => row.findAll('td').map(td => td.text()));

test('shows the text for empty tables in the table', async () => {
  const provider = new ArrayTableProvider([{ name: 'a' }, { name: 'b' }], []);
  const wrapper = mount(VirtualTable, { props: { provider, emptyText: 'The file is empty.' }, global: { mocks } });
  await flushPromises();
  expect(wrapper.findAll('thead th').map(th => th.text()).slice(1)).toEqual(['a', 'b']);
  expect(wrapper.get('tbody .empty-row td').text()).toBe('The file is empty.');
  expect(wrapper.get('tbody .empty-row td').attributes('colspan')).toBe('3');
});

test('shows the rows of the CSV, also without header row', async () => {
  const provider = await csvProvider('id;name\n1;"Doe; John"\n2;Jane\n');
  const wrapper = await mountTable(provider);
  const grid = wrapper.get('table');
  expect(grid.attributes()).toMatchObject({ 'role': 'grid', 'aria-label': 'data.csv', 'aria-rowcount': '3', 'aria-colcount': '3' });
  expect(wrapper.findAll('thead th').map(th => th.text())).toEqual(['table.rowNumber', 'id', 'name']);
  expect(cells(wrapper)).toEqual([['1', 'Doe; John'], ['2', 'Jane']]);
  expect(wrapper.get('.virtual-table-status').text()).toBe('table.rows{"count":"2"}');
  expect(wrapper.find('.spinner-border').exists()).toBe(false);

  provider.setHeader(false);
  await flushPromises();
  expect(grid.attributes('aria-rowcount')).toBe('4');
  expect(wrapper.findAll('thead th').map(th => th.text())).toEqual(['table.rowNumber', 'table.column{"index":1}', 'table.column{"index":2}']);
  expect(cells(wrapper)[0]).toEqual(['id', 'name']);
  expect(wrapper.find('.spinner-border').exists()).toBe(false);
});

test('the row count is unknown, scrolling loads more and no spinner is shown while a file is read in parts', async () => {
  const lines = Array.from({ length: 20000 }, (_, i) => `${i},row ${i}`);
  const provider = await csvProvider(`a,b\n${lines.join('\n')}`);
  const wrapper = await mountTable(provider);
  expect(provider.complete).toBe(false);
  expect(wrapper.get('table').attributes('aria-rowcount')).toBe('-1');
  expect(wrapper.get('.virtual-table-status').text()).toMatch(/^table\.loadedRows.* · table\.scrollToLoadMore$/);
  expect(wrapper.find('.spinner-border').exists()).toBe(false);
});

test('adds a column with the prefix slots and replaces the cells with the cell slot', async () => {
  const provider = new ArrayTableProvider([{ name: 'a' }, { name: 'b', align: 'end' }], [['x', 1], ['y', 2]]);
  const wrapper = mount(VirtualTable, {
    props: { provider },
    slots: {
      prefixHeader: '<input type="checkbox" class="all">',
      prefix: '<template #prefix="{ index }"><input type="checkbox" :data-index="index"></template>',
      cell: '<template #cell="{ text, column }"><i>{{ column.name }}={{ text }}</i></template>'
    },
    global: { mocks }
  });
  await flushPromises();
  expect(wrapper.get('table').attributes('aria-colcount')).toBe('4');
  expect(wrapper.find('thead input.all').exists()).toBe(true);
  expect(wrapper.findAll('tbody input').map(input => input.attributes('data-index'))).toEqual(['0', '1']);
  expect(cells(wrapper)).toEqual([['', 'a=x', 'b=1'], ['', 'a=y', 'b=2']]);
  expect(wrapper.findAll('tbody td.text-end')).toHaveLength(2);
});

test('expands a row on click or Enter, but not on clicks on controls', async () => {
  const provider = new ArrayTableProvider([{ name: 'a' }], [['x'.repeat(400)], ['y']]);
  const wrapper = mount(VirtualTable, {
    props: { provider },
    slots: { prefix: '<input type="checkbox">' },
    global: { mocks },
    attachTo: document.body
  });
  await flushPromises();
  const rows = () => wrapper.findAll('tbody tr[aria-rowindex]');
  expect(cells(wrapper)[0][1]).toHaveLength(301);

  await wrapper.find('tbody input').trigger('click');
  expect(wrapper.findAll('tbody tr.expanded')).toHaveLength(0);

  await rows()[0].find('td[data-col="0"]').trigger('click');
  expect(rows()[0].attributes('aria-expanded')).toBe('true');
  expect(cells(wrapper)[0][1]).toHaveLength(400);

  await rows()[1].find('td[data-col="0"]').trigger('focusin');
  await rows()[1].find('td[data-col="0"]').trigger('keydown', { key: 'Enter' });
  expect(rows().map(row => row.attributes('aria-expanded'))).toEqual(['false', 'true']);
  wrapper.unmount();
});

class ColumnarProvider extends ArrayTableProvider {
  constructor(rows, columns) {
    super(
      Array.from({ length: columns }, (_, c) => ({ name: `c${c}` })),
      Array.from({ length: rows }, (row, r) => Array.from({ length: columns }, (cell, c) => `r${r}c${c}`))
    );
    this.columnar = true;
    this.requests = [];
  }

  async getRows(start, end, signal, { columns: [first, last] }) { // eslint-disable-line require-await
    this.requests.push([start, end, first, last]);
    return this.rows.slice(start, end).map(row => row.slice(first, last));
  }
}

test('requests only the visible columns of columnar providers in blocks', async () => {
  const provider = new ColumnarProvider(3000, 200);
  const wrapper = await mountTable(provider);
  // Without layout, the table assumes 1000 x 600 px
  expect(provider.requests).toEqual([[0, 1000, 0, 50]]);
  const shown = wrapper.findAll('thead th[data-col]:not([data-col="-1"])').map(th => th.text());
  expect(shown[0]).toBe('c0');
  expect(shown.length).toBeLessThan(50);
  expect(cells(wrapper)[0][0]).toBe('r0c0');
  expect(wrapper.findAll('tbody tr[aria-rowindex]')[0].findAll('td.spacer')).toHaveLength(1);
  expect(wrapper.get('table').attributes('aria-colcount')).toBe('201');
  wrapper.unmount();
});

test('the row number header is the tab stop if the focused cell is not rendered', async () => {
  const provider = new ColumnarProvider(3000, 200);
  const wrapper = await mountTable(provider);
  const tabStops = () => wrapper.findAll('[tabindex="0"]').map(el => [el.attributes('data-row'), el.attributes('data-col')]);
  expect(tabStops()).toEqual([['-1', '-1']]);

  await wrapper.get('tbody td[data-row="1"][data-col="2"]').trigger('focusin');
  expect(tabStops()).toEqual([['1', '2']]);

  const scroller = wrapper.get('.virtual-table-scroller').element;
  scroller.scrollTop = 50000;
  await wrapper.get('.virtual-table-scroller').trigger('scroll');
  await flushPromises();
  expect(wrapper.find('tbody td[data-row="1"]').exists()).toBe(false);
  expect(tabStops()).toEqual([['-1', '-1']]);
  wrapper.unmount();
});

test('shows at most 500,000 rows', async () => {
  const provider = new ArrayTableProvider([{ name: 'a' }], []);
  provider.rowCount = 600000;
  provider.totalRows = 600000;
  const wrapper = mount(VirtualTable, { props: { provider }, global: { mocks } });
  await flushPromises();
  expect(wrapper.get('table').attributes('aria-rowcount')).toBe('500001');
  expect(wrapper.get('.virtual-table-status').text()).toBe('table.limitedRowsOf{"count":"500000","total":"600000"}');
  wrapper.unmount();
});

test('the filtered provider searches the loaded rows of the searchable columns', async () => {
  const provider = new ArrayTableProvider([{ name: 'a' }, { name: 'b', searchable: false }], [['Alpha', 'x'], ['beta', 'alpha'], ['ALPHABET', 'y']]);
  const filtered = new FilteredTableProvider(provider, ' alpha ', { pageSize: 1 });
  await filtered.open();
  expect(await filtered.getRows(0, 10)).toEqual([['Alpha', 'x'], ['ALPHABET', 'y']]);
  expect(filtered.rowCount).toBe(2);
  expect(filtered.complete).toBe(true);
  expect(filtered.loading).toBe(false);
});

test('formats the values again and filters them again if the language changes, without requesting the rows again', async () => {
  const words = { en: ['yes', 'no'], de: ['ja', 'nein'] };
  const state = reactive({ uiLanguage: 'en' });
  const setLocale = locale => {
    state.uiLanguage = locale;
  };
  const provider = new ArrayTableProvider([{ name: 'flag', format: value => words[state.uiLanguage][value ? 0 : 1] }], [[true], [false]]);
  let requests = 0;
  const getRows = provider.getRows.bind(provider);
  provider.getRows = (...args) => {
    requests++;
    return getRows(...args);
  };
  const wrapper = mount(DataTable, { props: { provider, filterLabel: 'filter' }, global: { mocks: { ...mocks, $store: { state } } } });
  await flushPromises();
  expect(cells(wrapper)).toEqual([['yes'], ['no']]);
  const loaded = requests;

  setLocale('de');
  await flushPromises();
  expect(cells(wrapper)).toEqual([['ja'], ['nein']]);
  expect(requests).toBe(loaded);

  await wrapper.get('input[type="search"]').setValue('nein');
  await flushPromises();
  expect(cells(wrapper)).toEqual([['nein']]);
  setLocale('en');
  await flushPromises();
  // The filter matches the shown text, which is now 'no'
  expect(cells(wrapper)).toEqual([]);
});
