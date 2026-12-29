/**
 * Shared Playwright helpers for accessing the Vuex store from browser callbacks.
 * Provides a single place to update if a better approach becomes available later.
 */

/**
 * Waits for the Vuex store to be ready, then returns a plain snapshot of
 * `state.search` along with the relevant search getters.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{
 *   collectionFilters: object,
 *   itemFilters: object,
 *   droppedFilters: {Global: Array, Collections: Array, Items: Array},
 *   getters: {
 *     hasActiveFilters: boolean,
 *     hasCollectionSearchCriteria: boolean,
 *     hasDroppedFilters: boolean,
 *     itemSearchParams: object,
 *     collectionSearchParams: object,
 *   }
 * } | null>}
 */
export async function getSearchState(page) {
  await page.waitForFunction(() => {
    const store = document.querySelector('[data-v-app]')
      ?.__vue_app__?.config?.globalProperties?.$store;
    return store?.state?.search !== undefined && store.state.browserReady;
  }, { timeout: 10000 });

  return page.evaluate(() => {
    const store = document.querySelector('[data-v-app]')
      ?.__vue_app__?.config?.globalProperties?.$store;
    const s = store?.state?.search;
    if (!s) {
      return null;
    }
    // CQL operator classes and Cql instances don't serialize across the page
    // boundary; replace them with markers that can be asserted on.
    const sanitizeRow = (row) => {
      if (!('operator' in row)) {
        return { ...row };
      }
      const { operator, ...rest } = row;
      return { ...rest, hasOperator: typeof operator === 'function' };
    };
    const sanitizeFilterSet = (filterSet) => ({
      ...filterSet,
      filters: filterSet.filters ? '<cql>' : null,
      rawFilters: (filterSet.rawFilters || []).map(sanitizeRow),
    });
    const sanitizeParams = (params) => ({
      ...params,
      filters: params.filters ? '<cql>' : null,
    });
    return {
      collectionFilters: sanitizeFilterSet(s.collectionFilters),
      itemFilters: sanitizeFilterSet(s.itemFilters),
      droppedFilters: {
        Global: (s.droppedFilters.Global || []).map(sanitizeRow),
        Collections: (s.droppedFilters.Collections || []).map(sanitizeRow),
        Items: (s.droppedFilters.Items || []).map(sanitizeRow),
      },
      getters: {
        hasActiveFilters: store.getters['search/hasActiveFilters'],
        hasCollectionSearchCriteria: store.getters['search/hasCollectionSearchCriteria'],
        hasDroppedFilters: store.getters['search/hasDroppedFilters'],
        itemSearchParams: sanitizeParams(store.getters['search/itemSearchParams']),
        collectionSearchParams: sanitizeParams(store.getters['search/collectionSearchParams']),
      }
    };
  });
}
