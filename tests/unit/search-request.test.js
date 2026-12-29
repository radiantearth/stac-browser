// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';
import { createTestStore, useMockServer } from './app.js';
import API from '../fixtures/instances/api.js';
import Utils from '../../src/utils.js';
import MapSelect from '../../src/components/maps/MapSelect.vue';

const server = useMockServer();

async function loadApi(config = {}) {
  const api = API.minimalApi({}, { defaultLimit: 5 });
  api.addManyItems(api.addCollection('collection1'), 5);
  api.addCollectionsExtension().addItemsExtension().addSearchExtension();
  await api.createServer(server);
  const url = api.root.getAbsoluteUrl();
  const { store } = createTestStore({ catalogUrl: url, ...config });
  await store.dispatch('load', { url, show: true });
  return store;
}

// The body of the global item search request, built like ApiSearch.loadResults
function searchBody(store) {
  const root = store.state.data;
  const filters = store.getters['search/requestParams']('Global', root);
  const sort = store.getters.defaultSort('Global', root);
  return Utils.addFiltersToLink(root.getSearchLink(), filters, store.state.searchResultsPerPage, sort).body;
}

describe('Item search request', () => {
  test('the default selection has an empty POST body', async () => {
    const store = await loadApi();
    expect(searchBody(store)).toEqual({});
  });

  test('item IDs, sort and limit are sent in the POST body', async () => {
    const store = await loadApi();
    store.commit('search/setItemFilters', { ids: ['test123'], sortby: 'properties.title', limit: 99 });
    expect(searchBody(store)).toEqual({
      ids: ['test123'],
      sortby: [{ field: 'properties.title', direction: 'asc' }],
      limit: 99
    });
  });

  test('without selected sort the configured default sort is used', async () => {
    const store = await loadApi({ defaultItemSort: '-properties.datetime' });
    expect(searchBody(store).sortby).toEqual([{ field: 'properties.datetime', direction: 'desc' }]);
  });

  test('reset clears all filters', async () => {
    const store = await loadApi();
    store.commit('search/setItemFilters', { limit: 5, ids: ['test123'] });
    store.commit('search/resetItemFilters');
    expect(searchBody(store)).toEqual({});
  });
});

describe('Manual spatial extent', () => {
  // Validates the values of the inputs (v-model.number, '' if emptied) like MapSelect does on change
  function validate(westLon, southLat, eastLon, northLat) {
    const component = { bboxValues: { westLon, southLat, eastLon, northLat }, validationErrors: null, $t: key => key };
    const valid = MapSelect.methods.validateBbox.call(component);
    return { valid, errors: component.validationErrors };
  }

  test('shows the incomplete error on the emptied field', () => {
    const { valid, errors } = validate(-116.1, '', -104, 60);
    expect(valid).toBe(false);
    expect(errors.southLat).toBe('mapping.bboxSelect.error.incomplete');
    expect(errors.northLat).toBeFalsy();
  });

  test('shows the invalid latitude error', () => {
    const { valid, errors } = validate(-116.1, -100, -104, 49);
    expect(valid).toBe(false);
    expect(errors.southLat).toBe('mapping.bboxSelect.error.invalidLat');
  });

  test('shows the latitude order error', () => {
    const { valid, errors } = validate(-116.1, 49, -104, 44.3);
    expect(valid).toBe(false);
    expect(errors.southLat).toBe('mapping.bboxSelect.error.latOrder');
  });

  test('shows the longitude order error when west is east of east', () => {
    const { valid, errors } = validate(-80, 10, -120, 20);
    expect(valid).toBe(false);
    expect(errors.westLon).toBe('mapping.bboxSelect.error.lonOrder');
  });

  test('allows crossing the antimeridian (positive west, negative east)', () => {
    const { valid, errors } = validate(170, -10, -170, 10);
    expect(valid).toBe(true);
    expect(errors.westLon).toBeFalsy();
  });
});
