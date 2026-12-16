// Runs the benchmark scenarios through the emulated STAC API of STAC Browser (src/stac-geoparquet).
import { StacGeoParquetApi } from '../../../src/stac-geoparquet/api.js';
import { toVirtualUrl } from '../../../src/stac-geoparquet/url.js';

let api = null;
let source = null;
let cid = null;
let traces = [];

async function get(path, method = 'GET', body = undefined) {
  const res = await api.handle({ url: toVirtualUrl(source, path), method, body });
  traces.push(res.trace);
  if (res.status !== 200) {
    throw new Error(`HTTP ${res.status}: ${res.data?.description}`);
  }
  return res.data;
}

const items = (limit, query = '') => get(`/collections/${encodeURIComponent(cid)}/items?limit=${limit}${query}`).then(d => d.features);
const search = (limit, query) => get(`/search?limit=${limit}&${query}`).then(d => d.features);

const scenarios = {
  async open({ url }) {
    api = new StacGeoParquetApi({ fetch: (u, init) => fetch(u, init) });
    source = url;
    await get('/');
    const collections = await get('/collections');
    cid = collections.collections[0].id;
    return { collections: collections.collections.length };
  },
  page1Light: ({ limit }) => items(limit),
  page5Light: ({ limit }) => items(limit, `&token=v1.${4 * limit}`),
  itemById: ({ midId }) => get(`/collections/${encodeURIComponent(cid)}/items/${encodeURIComponent(midId)}`).then(item => [item]),
  searchBbox: ({ limit, bbox }) => search(limit, `bbox=${bbox.join(',')}`),
  searchDatetime: ({ limit, datetime }) => search(limit, `datetime=${datetime.join('/')}`),
  searchCloud: ({ limit }) => search(limit, `filter=${encodeURIComponent('"eo:cloud_cover" < 10')}`),
  sortDatetimeDesc: ({ limit }) => search(limit, 'sortby=-datetime')
};

self.onmessage = async ({ data }) => {
  const { id, method, args } = data;
  try {
    if (!scenarios[method]) {
      throw new Error('Not applicable');
    }
    traces = [];
    const t0 = performance.now();
    const value = await scenarios[method](args);
    const ms = performance.now() - t0;
    const sum = key => traces.reduce((s, t) => s + (t.counters[key] || 0), 0);
    const list = Array.isArray(value) ? value : null;
    self.postMessage({ id, result: {
      ms,
      requests: sum('requests'),
      bytes: sum('bytes'),
      rowGroupsPruned: sum('rowGroupsPruned'),
      rowsScanned: sum('rowsScanned'),
      hydrated: sum('hydrated'),
      count: list ? list.length : undefined,
      info: list ? undefined : value,
      traces
    } });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
