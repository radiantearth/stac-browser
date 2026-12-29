// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import API from '../fixtures/instances/api.js';
import Queryable from '../../src/models/cql2/queryable.js';
import CqlValue from '../../src/models/cql2/value.js';
import { CqlEqual } from '../../src/models/cql2/operators/comparison.js';

const DATETIME = '2025-05-01T00:00:00.000Z/2025-05-29T00:00:00.000Z';
const DROPPED_NONE = { Global: [], Collections: [], Items: [] };

const server = useMockServer();

// A row as the search form creates it, but without an operator class (incomplete)
const rawFilter = (queryableId) => ({ id: `${queryableId}-test`, queryable: { id: queryableId }, value: null, operator: null, negate: false });

async function loadSearchStore({ cql = false } = {}) {
  const api = API.minimalApi({}, { defaultLimit: 5 });
  const collection = api.addCollection('collection1').setMetadata({ title: 'Test Collection 1' });
  api.addManyItems(collection, 5);
  api.addCollectionsExtension().addItemsExtension().addSearchExtension();
  if (cql) {
    // CQL encoding for the global item search (Features advertises no CQL here)
    api.root.addConformsTo('http://www.opengis.net/spec/cql2/1.0/conf/cql2-text');
  }
  await api.createServer(server);
  const url = api.root.getAbsoluteUrl();
  const { store } = createTestStore({ catalogUrl: url });
  await store.dispatch('load', { url, show: true });
  return store;
}

const search = store => store.state.search;
const getter = (store, name) => store.getters[`search/${name}`];

function carry(store, supportedIds, { targetType = 'Items', fail = false, sortables = [] } = {}) {
  return store.dispatch('search/carryToItemSearch', {
    collection: {},
    fetchQueryables: () => fail
      ? Promise.reject(new Error('Failed to fetch queryables'))
      : Promise.resolve(supportedIds.map(id => new Queryable(id, {}))),
    fetchSortables: () => Promise.resolve(sortables),
    targetType
  });
}

describe('Vuex search module', () => {
  let store;
  beforeEach(async () => {
    store = await loadSearchStore();
  });

  test('module initializes with correct default state', () => {
    const { itemFilters, collectionFilters, droppedFilters } = search(store);
    expect(itemFilters.datetime).toBeNull();
    expect(itemFilters.bbox).toBeNull();
    expect(itemFilters.limit).toBeNull();
    expect(itemFilters.filters).toBeNull();
    expect(collectionFilters.filters).toBeNull();
    expect(droppedFilters).toEqual(DROPPED_NONE);
    expect(getter(store, 'hasActiveFilters')).toBe(false);
    expect(getter(store, 'hasCollectionSearchCriteria')).toBe(false);
    expect(getter(store, 'hasDroppedFilters')).toBe(false);
  });

  test('datetime, bbox and limit are per-bucket, not aliased across search modes', () => {
    store.commit('search/setCollectionFilters', { datetime: DATETIME, limit: 10 });
    const { itemFilters, collectionFilters } = search(store);
    expect(collectionFilters.datetime).toBe(DATETIME);
    expect(collectionFilters.limit).toBe(10);
    // Carry-over happens only at navigation, gated on the target's conformance
    expect(itemFilters.datetime).toBeNull();
    expect(itemFilters.limit).toBeNull();
  });

  test('itemFilters and collectionFilters are independent', () => {
    store.commit('search/setItemFilters', { q: ['sentinel'] });
    store.commit('search/setCollectionFilters', { q: ['landsat'] });
    expect(search(store).itemFilters.q).toEqual(['sentinel']);
    expect(search(store).collectionFilters.q).toEqual(['landsat']);
  });

  test('reset clears all state', () => {
    store.commit('search/setItemFilters', { datetime: DATETIME, q: ['sentinel'] });
    store.commit('search/reset');
    const { itemFilters, collectionFilters, droppedFilters } = search(store);
    expect(itemFilters.datetime).toBeNull();
    expect(itemFilters.q).toEqual([]);
    expect(collectionFilters.q).toEqual([]);
    expect(droppedFilters).toEqual(DROPPED_NONE);
  });

  test('getters reflect current state correctly', () => {
    store.commit('search/setItemFilters', { limit: 20, q: ['sentinel'] });
    store.commit('search/setCollectionFilters', { q: ['landsat'] });
    expect(getter(store, 'hasActiveFilters')).toBe(true);
    expect(getter(store, 'hasCollectionSearchCriteria')).toBe(true);
    expect(getter(store, 'itemSearchParams').limit).toBe(20);
    expect(getter(store, 'itemSearchParams').q).toEqual(['sentinel']);
    expect(getter(store, 'collectionSearchParams').q).toEqual(['landsat']);
  });

  test('presentational settings alone are no search criteria', () => {
    store.commit('search/setCollectionFilters', { sortby: 'title', limit: 10 });
    expect(getter(store, 'hasActiveFilters')).toBe(true);
    expect(getter(store, 'hasCollectionSearchCriteria')).toBe(false);
  });
});

describe('Filter carry-over into item search', () => {
  let store;
  beforeEach(async () => {
    store = await loadSearchStore({ cql: true });
  });

  test('conformance-gated fields are carried or dropped; the collection search is untouched', async () => {
    store.commit('search/setCollectionFilters', { q: ['sentinel'], datetime: DATETIME, limit: 10 });
    await carry(store, []);

    const { itemFilters, collectionFilters, droppedFilters } = search(store);
    // The test API supports basic filters for Features, but no free-text
    expect(itemFilters.datetime).toBe(DATETIME);
    expect(itemFilters.limit).toBe(10);
    expect(itemFilters.q).toEqual([]);
    expect(droppedFilters.Items).toContainEqual({ type: 'freeText', terms: ['sentinel'] });
    expect(collectionFilters.q).toEqual(['sentinel']);
    expect(collectionFilters.datetime).toBe(DATETIME);
    expect(collectionFilters.limit).toBe(10);
  });

  test('all dropped search terms are reported', async () => {
    store.commit('search/setCollectionFilters', { q: ['sentinel', 'radar'] });
    await carry(store, []);
    expect(search(store).droppedFilters.Items).toEqual([{ type: 'freeText', terms: ['sentinel', 'radar'] }]);
  });

  test('item filters that the target does not support are kept, but not requested', () => {
    store.commit('search/setItemFilters', { ids: ['example-item-1'], q: ['sentinel'], sortby: 'properties.title', limit: 7 });
    // Features advertises neither ids, free-text nor sort in this test API
    const params = store.getters['search/requestParams']('Items', store.state.data);
    expect(params.ids).toEqual([]);
    expect(params.q).toEqual([]);
    expect(params.sortby).toBeNull();
    expect(params.limit).toBe(7);
    expect(search(store).itemFilters.ids).toEqual(['example-item-1']);
    expect(search(store).itemFilters.q).toEqual(['sentinel']);
  });

  test('sortby is validated against the target sortables and translated to item properties', async () => {
    store.commit('search/setCollectionFilters', { sortby: '-title', q: ['sentinel'] });

    // The test API advertises item-search#sort, but no sort for Features
    await carry(store, [], { targetType: 'Items' });
    expect(search(store).itemFilters.sortby).toBeNull();
    expect(search(store).droppedFilters.Items).toContainEqual({ type: 'sort', sortby: '-title' });

    // Without advertised sortables, the collection field is translated to the
    // matching default item property
    await carry(store, [], { targetType: 'Global' });
    expect(search(store).itemFilters.sortby).toBe('-properties.title');
    expect(search(store).droppedFilters.Global.filter(f => f.type === 'sort')).toHaveLength(0);

    // Advertised sortables win over the fallback
    await carry(store, [], { targetType: 'Global', sortables: ['title'] });
    expect(search(store).itemFilters.sortby).toBe('-title');

    // A field that is not sortable at the target is dropped despite sort support
    store.commit('search/setCollectionFilters', { sortby: 'keywords' });
    await carry(store, [], { targetType: 'Global', sortables: ['properties.datetime'] });
    expect(search(store).itemFilters.sortby).toBeNull();
    expect(search(store).droppedFilters.Global).toContainEqual({ type: 'sort', sortby: 'keywords' });
  });

  test('CQL rows are dropped when unsupported or incomplete; the source keeps them', async () => {
    store.commit('search/setCollectionFilters', {
      rawFilters: [rawFilter('eo:cloud_cover'), rawFilter('s2:mgrs_tile')],
      filterLogic: { andOr: 'and', negate: false }
    });
    await carry(store, ['eo:cloud_cover'], { targetType: 'Global' });

    const { itemFilters, collectionFilters, droppedFilters } = search(store);
    // s2:mgrs_tile is unsupported, eo:cloud_cover is supported but has no operator
    expect(itemFilters.rawFilters).toHaveLength(0);
    expect(itemFilters.filters).toBeNull();
    const droppedIds = droppedFilters.Global.filter(f => f.type === 'cql2').map(f => f.queryable.id);
    expect(droppedIds).toEqual(expect.arrayContaining(['eo:cloud_cover', 's2:mgrs_tile']));
    expect(collectionFilters.rawFilters).toHaveLength(2);
  });

  test('complete CQL rows are rebuilt with their operator classes', async () => {
    const queryable = new Queryable('eo:cloud_cover', { type: 'number' });
    const complete = { id: 'cc', queryable, operator: CqlEqual, value: CqlValue.create(10), negate: true };
    store.commit('search/setCollectionFilters', {
      rawFilters: [complete, rawFilter('s2:mgrs_tile')],
      filterLogic: { andOr: 'and', negate: false }
    });
    await carry(store, ['eo:cloud_cover'], { targetType: 'Global' });

    const { itemFilters, droppedFilters } = search(store);
    expect(itemFilters.rawFilters.map(f => f.id)).toEqual(['cc']);
    expect(itemFilters.filters.toText()).toEqual({ 'filter-lang': 'cql2-text', filter: 'NOT (eo:cloud_cover = 10)' });
    expect(droppedFilters.Global.filter(f => f.type === 'cql2').map(f => f.queryable.id)).toEqual(['s2:mgrs_tile']);
  });

  test('CQL rows are dropped without reconciliation when the target does not support CQL', async () => {
    store.commit('search/setCollectionFilters', {
      rawFilters: [rawFilter('eo:cloud_cover')],
      filterLogic: { andOr: 'and', negate: false }
    });
    // Features advertises no CQL conformance in this test API
    await carry(store, ['eo:cloud_cover'], { targetType: 'Items' });

    const { itemFilters, collectionFilters, droppedFilters } = search(store);
    expect(itemFilters.rawFilters).toHaveLength(0);
    expect(itemFilters.filters).toBeNull();
    expect(droppedFilters.Items.filter(f => f.type === 'cql2')).toHaveLength(1);
    expect(collectionFilters.rawFilters).toHaveLength(1);
  });

  test('a failed queryables fetch neither destroys state nor reports filters as unsupported', async () => {
    store.commit('search/setCollectionFilters', {
      q: ['sentinel'],
      rawFilters: [rawFilter('eo:cloud_cover')],
      filterLogic: { andOr: 'and', negate: false }
    });
    await carry(store, ['eo:cloud_cover'], { targetType: 'Global', fail: true });

    const { itemFilters, collectionFilters, droppedFilters } = search(store);
    expect(itemFilters.rawFilters).toHaveLength(0);
    expect(itemFilters.filters).toBeNull();
    expect(droppedFilters.Global.filter(f => f.type === 'cql2')).toHaveLength(0);
    expect(collectionFilters.rawFilters).toHaveLength(1);
  });

  test('item-only fields survive the carry-over', async () => {
    store.commit('search/setItemFilters', { ids: ['item1'], collections: ['collection1'] });
    store.commit('search/setCollectionFilters', { q: ['sentinel'] });
    await carry(store, []);

    expect(search(store).itemFilters.ids).toEqual(['item1']);
    expect(search(store).itemFilters.collections).toEqual(['collection1']);
  });

  test('repeating the carry-over for another collection re-evaluates from the collection search', async () => {
    store.commit('search/setCollectionFilters', { datetime: DATETIME });
    await carry(store, []);
    // The user changes the item filters in between
    store.commit('search/setItemFilters', { datetime: null, q: ['sentinel'] });
    await carry(store, []);

    expect(search(store).itemFilters.datetime).toBe(DATETIME);
    expect(search(store).itemFilters.q).toEqual([]);
  });
});
