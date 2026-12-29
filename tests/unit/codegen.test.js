// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import API from '../fixtures/instances/api.js';
import JavaScriptGenerator from '../../src/codegen/JavaScriptGenerator.js';
import PythonGenerator from '../../src/codegen/PythonGenerator.js';
import RustGenerator from '../../src/codegen/RustGenerator.js';
import { CqlIn } from '../../src/models/cql2/operators/array.js';
import Queryable from '../../src/models/cql2/queryable.js';
import CqlValue from '../../src/models/cql2/value.js';
import SearchFilter from '../../src/components/SearchFilter.vue';
import QueryableInput from '../../src/components/QueryableInput.vue';

// The generated example code

const server = useMockServer();

const ID = new Queryable('id', { type: 'string', title: 'Identifier' });
const TEXT_MODE = { textMode: true, jsonMode: false, advancedComparison: true, arrayOperators: false };
const JSON_MODE = { textMode: false, jsonMode: true, advancedComparison: false, arrayOperators: false };

async function loadApi(method = 'POST') {
  const api = API.minimalApi({})
    .addCollectionsExtension()
    .addItemsExtension()
    .addSearchExtension({ methods: [method] })
    .addFilterExtension();
  const collection = api.addCollection('test-collection-1');
  api.addManyItems(collection, 1);
  await api.createServer(server);
  const url = api.root.getAbsoluteUrl();
  const { store } = createTestStore({ catalogUrl: url });
  await store.dispatch('load', { url, show: true });
  return { store, catalogUrl: url, collection };
}

async function searchLink(method) {
  const { store, catalogUrl } = await loadApi(method);
  return { catalogUrl, link: store.state.data.getSearchLink() };
}

// A filter row as the search form creates it from the text typed into the input,
// with the first operator of the queryable
const row = (queryable, input, { negate = false, mode = TEXT_MODE } = {}) => ({
  queryable,
  operator: queryable.getOperators(mode)[0],
  value: CqlValue.create(QueryableInput.methods.castValue.call({ queryable }, input)),
  negate
});

// A row switched to another operator, which gets the default value of the operator
const rowWithOperator = (queryable, operator) => ({ queryable, operator, value: operator.getDefaultValue(queryable), negate: false });

const buildFilter = (rows, mode = TEXT_MODE) => SearchFilter.methods.buildFilter.call({ filters: rows, filtersAndOr: 'and', filtersNegate: false, cql: mode });

async function generate(rows, { method = 'POST', mode = TEXT_MODE } = {}) {
  const { catalogUrl, link } = await searchLink(method);
  return new JavaScriptGenerator(catalogUrl, link).generate({ filters: buildFilter(rows, mode) });
}

test('generates valid example code for a text-only CQL backend', async () => {
  const code = await generate([row(ID, 'test123')]);
  expect(code).toContain('"filter-lang": "cql2-text"');
  expect(code).toContain('"filter": "id = \'test123\'"');
  expect(code).not.toContain('"filters":');
});

test('escapes every apostrophe in cql2-text strings', async () => {
  const code = await generate([row(ID, "it's Tom's")]);
  expect(code).toContain(`"filter": "id = 'it''s Tom''s'"`);
});

test('keeps the negation in cql2-text', async () => {
  const code = await generate([row(ID, 'test123', { negate: true })]);
  expect(code).toContain(`"filter": "NOT (id = 'test123')"`);
});

test('writes backslashes, unusual property names and incomplete filters as the CQL2 grammar requires', async () => {
  const code = await generate([
    row(ID, 'C:\\new'),
    row(new Queryable('my-prop', { type: 'string', title: 'Hyphenated' }), 'a'),
    row(new Queryable('date', { type: 'string', title: 'Keyword' }), 'b'),
    // Empty inputs and lists are incomplete and left out
    row(new Queryable('gsd', { type: 'number', title: 'Resolution' }), ''),
    rowWithOperator(ID, CqlIn)
  ]);
  const filter = JSON.parse(code.match(/"filter": (".*")/)[1]);
  expect(filter).toBe(`id = 'C:\\\\new' AND "my-prop" = 'a' AND "date" = 'b'`);
});

test('keeps the cql2-json filter as object for GET item-search JavaScript code', async () => {
  const code = await generate([row(ID, 'clouds', { mode: JSON_MODE })], { method: 'GET', mode: JSON_MODE });
  expect(code).toContain('const url = "https://stac.example/api/search?');
  expect(code).toContain('filter-lang=cql2-json');
  expect(code).toContain('filter=');
  expect(code).toContain('await fetch(url);');
  expect(code).not.toContain('method: "POST"');
});

describe('Example code of the languages', () => {
  test('dependencies and output files', async () => {
    const { catalogUrl, link } = await searchLink('POST');
    const python = new PythonGenerator(catalogUrl, link);
    expect(python.installDependencies).toBe('pip install pystac-client');
    expect(python.outputFile).toBe('search.py');
    expect(new RustGenerator(catalogUrl, link).installDependencies).toContain('cargo add serde_json stac stac-io');
    expect(new JavaScriptGenerator(catalogUrl, link).outputFile).toBe('search.mjs');
  });

  test('Python and JavaScript code without filters', async () => {
    const { catalogUrl, link } = await searchLink('POST');
    const python = new PythonGenerator(catalogUrl, link).generate({});
    expect(python).toContain('from pystac_client import Client');
    expect(python).toContain('results = catalog.search(');
    expect(python).not.toContain('const searchUrl =');
    const javascript = new JavaScriptGenerator(catalogUrl, link).generate({});
    expect(javascript).toContain('await fetch(');
    expect(javascript).not.toContain('from pystac_client import Client');
  });

  test('Python code contains the values of the filters', async () => {
    const { catalogUrl, link } = await searchLink('POST');
    // As the search form sets them
    const code = new PythonGenerator(catalogUrl, link).generate({
      collections: ['test-collection-1'],
      ids: ['test-item-123'],
      bbox: [-116.1, 44.3, -104, 49],
      datetime: [new Date('2025-01-01T00:00:00Z'), new Date('2026-12-31T23:59:59.999Z')],
      limit: 99,
      sortby: 'properties.title'
    });
    expect(code).toContain('results = catalog.search(');
    expect(code).toContain('collections=["test-collection-1"]');
    expect(code).toContain('ids=["test-item-123"]');
    expect(code).toContain('bbox=[-116.1, 44.3, -104, 49]');
    expect(code).toMatch(/datetime=.*2025-01-01.*2026-12-31/);
    expect(code).toContain('max_items=99');
    expect(code).toContain('sortby="properties.title"');
  });

  test('Python code of the item search of a collection is scoped to the collection', async () => {
    const { store, catalogUrl, collection } = await loadApi();
    await store.dispatch('load', { url: collection.getAbsoluteUrl(), show: true });
    const code = new PythonGenerator(catalogUrl, store.state.data.getApiItemsLink()).generate({});
    expect(code).toContain('results = catalog.search(');
    expect(code).toContain('collections=["test-collection-1"]');
  });
});
