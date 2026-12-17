// The emulated STAC API: routes requests for virtual URLs to the datasets.
import { getItemParquetAssets, getVirtualItemsLink } from './assets.js';
import { matchesCollection, parseCollectionSearch } from './collections.js';
import { Dataset } from './dataset.js';
import { ApiError, notFound } from './errors.js';
import { rowToItem } from './convert.js';
import { createIO, sourceError } from './parquet.js';
import { LruMap, readPositions, SearchState } from './query.js';
import { queryableProperties, sortableProperties } from './queryables.js';
import { parseSearch, searchKey, toExpression, toToken } from './search.js';
import { Trace } from './trace.js';
import { PARTIAL_HEADER, splitVirtualUrl, toVirtualUrl } from './url.js';

export const CQL2_CONFORMANCE = [
  'http://www.opengis.net/spec/cql2/1.0/conf/cql2-text',
  'http://www.opengis.net/spec/cql2/1.0/conf/cql2-json',
  'http://www.opengis.net/spec/cql2/1.0/conf/basic-cql2',
  'http://www.opengis.net/spec/cql2/1.0/conf/advanced-comparison-operators',
  'http://www.opengis.net/spec/cql2/1.0/conf/case-insensitive-comparison',
  'http://www.opengis.net/spec/cql2/1.0/conf/accent-insensitive-comparison',
  'http://www.opengis.net/spec/cql2/1.0/conf/array-functions',
  'http://www.opengis.net/spec/cql2/1.0/conf/arithmetic'
];

const COLLECTION_SEARCH_CONFORMANCE = [
  'https://api.stacspec.org/v1.0.0/collection-search',
  'https://api.stacspec.org/v1.0.0-rc.1/collection-search#free-text'
];

const BASE_CONFORMANCE = [
  'https://api.stacspec.org/v1.0.0/core',
  'https://api.stacspec.org/v1.0.0/collections'
];

// Items of Collections
const FEATURES_CONFORMANCE = [
  'https://api.stacspec.org/v1.0.0/ogcapi-features',
  'https://api.stacspec.org/v1.0.0/ogcapi-features#sort',
  'https://api.stacspec.org/v1.0.0/ogcapi-features#filter',
  'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core',
  'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson',
  'http://www.opengis.net/spec/ogcapi-features-3/1.0/conf/filter',
  'http://www.opengis.net/spec/ogcapi-features-3/1.0/conf/features-filter',
  ...CQL2_CONFORMANCE
];

// Item search across Collections, only for files with Items
const SEARCH_CONFORMANCE = [
  'https://api.stacspec.org/v1.0.0/item-search',
  'https://api.stacspec.org/v1.0.0/item-search#sort',
  'https://api.stacspec.org/v1.0.0/item-search#filter'
];

// Items in stac-geoparquet of a Collection in a file with Collections, if it has no items link of its own
function mirrorAssets(collection, base) {
  const hasItemsLink = Array.isArray(collection.links) && collection.links.some(l => l?.rel === 'items' && typeof l.href === 'string');
  return hasItemsLink ? [] : getItemParquetAssets(collection, base);
}

function collectionBase(collection, source) {
  // Relative hrefs are resolved against the self link as in STAC, without it against the source
  const self = Array.isArray(collection.links) ? collection.links.find(l => l?.rel === 'self' && typeof l.href === 'string') : null;
  return self ? new URL(self.href, source).toString() : source;
}

/**
 * Conformance classes of a dataset: searching for collections only makes sense if there are several.
 */
export function conformance(dataset) {
  let items = [...FEATURES_CONFORMANCE, ...SEARCH_CONFORMANCE];
  if (dataset.kind === 'collections') {
    const mirrored = [...dataset.collections.values()].some(c => mirrorAssets(c, collectionBase(c, dataset.source)).length > 0);
    items = mirrored ? FEATURES_CONFORMANCE : [];
  }
  return [
    ...BASE_CONFORMANCE,
    ...(dataset.collections.size > 1 ? COLLECTION_SEARCH_CONFORMANCE : []),
    ...items
  ];
}

export const DEFAULT_OPTIONS = {
  // Range cache shared by all files
  cacheBytes: 256 * 1024 * 1024,
  // Footers and small files that are kept across page loads (Cache API), 0 disables it
  persistentEntries: 30,
  // Files up to this size are read completely at once
  wholeFileBytes: 10 * 1024 * 1024,
  // Ranges that are requested at the same time are fetched with one request if they are this close,
  // up to a size of coalesceMax
  coalesceGap: 512 * 1024,
  coalesceMax: 16 * 1024 * 1024,
  // Requests that would read more are rejected
  maxBytesPerRequest: 200 * 1024 * 1024,
  // Row groups that are scanned at the same time
  parallelReads: 4,
  // Load items from their self link if the file is not read completely (falls back to the row)
  hydrateItems: true,
  hydrateTimeout: 10000,
  // The Collection is loaded from the collection link of the items if the links of the first row group are at most this large
  linkedCollectionBytes: 2 * 1024 * 1024,
  // Columns of the items in lists for large files, the full item is read when it's shown
  partialColumns: ['id', 'collection', 'bbox', 'datetime', 'start_datetime', 'end_datetime', 'title']
};

const GEOJSON = 'application/geo+json';
const JSON_TYPE = 'application/json';
const STRUCTURAL_RELS = new Set(['self', 'root', 'parent', 'collection', 'items', 'child', 'item']);
const QUERYABLES_REL = 'http://www.opengis.net/def/rel/ogc/1.0/queryables';
const SORTABLES_REL = 'http://www.opengis.net/def/rel/ogc/1.0/sortables';

const enc = encodeURIComponent;

// Makes the hrefs of links and assets absolute, relative to the original location of the item
function absolutize(item, base) {
  const abs = href => {
    try {
      return new URL(href, base).toString();
    } catch {
      return href;
    }
  };
  for (const link of item.links) {
    if (link && typeof link.href === 'string') {
      link.href = abs(link.href);
    }
  }
  for (const asset of Object.values(item.assets || {})) {
    if (asset && typeof asset.href === 'string') {
      asset.href = abs(asset.href);
    }
  }
}

function parseJson(value) {
  try {
    return typeof value === 'string' ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function response(status, data, type = JSON_TYPE, headers = {}) {
  return { status, headers: { 'content-type': type, ...headers }, data };
}

function sniffer(fetchFn) {
  return async (url, trace) => {
    if (/\.(geo)?parquet$/i.test(new URL(url).pathname)) {
      return 'parquet';
    }
    // Read the first bytes: "PAR1" for Parquet files
    const controller = new AbortController();
    trace.count('requests');
    const res = await fetchFn(url, { headers: { Range: 'bytes=0-3' }, signal: controller.signal });
    if (!res.ok) {
      throw sourceError(url, res.status);
    }
    const reader = res.body.getReader();
    let bytes = new Uint8Array(0);
    while (bytes.length < 4) {
      // eslint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      const merged = new Uint8Array(bytes.length + value.length);
      merged.set(bytes);
      merged.set(value, bytes.length);
      bytes = merged;
    }
    controller.abort();
    return new TextDecoder().decode(bytes.subarray(0, 4)) === 'PAR1' ? 'parquet' : 'json';
  };
}

export class StacGeoParquetApi {

  /**
   * @param {object} config
   * @param {function(string, RequestInit=): Promise<Response>} config.fetch - Fetch for all data requests
   * @param {function(string): Promise<{url: string, headers: object}>} [config.prepare] - URL and headers that fetch uses for a URL
   * @param {function(string, object=, number=): Promise<string>} [config.translate] - Texts for users in their language
   * @param {object} [config.options] - See DEFAULT_OPTIONS
   */
  constructor({ fetch: fetchFn, prepare = null, translate = null, options = {} }) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.fetch = fetchFn;
    this.translate = translate;
    this.env = {
      io: createIO(fetchFn, this.options.cacheBytes, this.options.persistentEntries, prepare, this.options.maxBytesPerRequest),
      options: this.options,
      sniff: sniffer(fetchFn),
      fetchJson: async (url, trace) => {
        trace.count('requests');
        const res = await fetchFn(url, { headers: { Accept: JSON_TYPE } });
        if (!res.ok) {
          throw sourceError(url, res.status);
        }
        return res.json();
      }
    };
    this.datasets = new LruMap(8);
    this.searches = new LruMap(50);
  }

  async dataset(source, trace) {
    // Datasets (and everything they cache) are only reused with the same credentials
    const key = `${await this.env.io.scope(source)}\n${source}`;
    let dataset = this.datasets.get(key);
    if (!dataset) {
      dataset = new Dataset(source, this.env);
      dataset.key = key;
      this.datasets.set(key, dataset);
    }
    try {
      return await dataset.init(trace);
    } catch (error) {
      this.datasets.delete(key);
      throw error;
    }
  }

  // Translates texts for users, null if that's not possible
  translator() {
    const cache = new Map();
    return (key, params = {}, plural = undefined) => {
      const id = JSON.stringify([key, params, plural]);
      if (!cache.has(id)) {
        const text = this.translate ? Promise.resolve(this.translate(key, params, plural)).catch(() => null) : Promise.resolve(null);
        cache.set(id, text);
      }
      return cache.get(id);
    };
  }

  /**
   * Describes the files of a source for users: format, size, contents.
   */
  async describe(source) {
    const dataset = await this.dataset(source, new Trace('DESCRIBE', source));
    const geo = parseJson(dataset.schemaFile.kv.geo);
    const meta = parseJson(dataset.schemaFile.kv['stac-geoparquet']);
    const primary = geo?.columns?.[geo.primary_column];
    let crs = null;
    if (primary && primary.crs === undefined) {
      // The default of GeoParquet
      crs = 'OGC:CRS84';
    }
    else if (primary?.crs?.id?.authority) {
      crs = `${primary.crs.id.authority}:${primary.crs.id.code}`;
    }
    else if (typeof primary?.crs?.name === 'string') {
      crs = primary.crs.name;
    }
    const files = dataset.files.filter(f => f.metadata).map(f => ({
      url: f.url,
      size: f.byteLength,
      rows: f.numRows,
      rowGroups: f.groups.length,
      createdBy: f.metadata.created_by || null,
      compression: [...new Set(f.metadata.row_groups.flatMap(rg => rg.columns.map(c => c.meta_data?.codec)).filter(Boolean))]
    }));
    return {
      source,
      kind: dataset.kind,
      sourceCollection: Boolean(dataset.sourceCollection),
      fileCount: dataset.files.length,
      files,
      collections: dataset.collections.size,
      versions: {
        stacGeoParquet: typeof meta?.version === 'string' ? meta.version : null,
        geoParquet: typeof geo?.version === 'string' ? geo.version : null
      },
      geometry: primary ? {
        column: geo.primary_column,
        encoding: primary.encoding || null,
        types: Array.isArray(primary.geometry_types) ? primary.geometry_types : [],
        crs
      } : null,
      columns: [...dataset.schemaFile.columns.keys()]
    };
  }

  /**
   * The Items of a Collection in a file with Collections, read from its collection-mirror assets.
   */
  async mirrorDataset(ctx, cid, trace) {
    const c = ctx.dataset.collections.get(cid);
    if (!c) {
      throw notFound(`Collection ${cid}`);
    }
    const files = mirrorAssets(c, collectionBase(c, ctx.source));
    if (files.length === 0) {
      throw notFound('Resource');
    }
    const key = `${ctx.dataset.key}\n${cid}`;
    let dataset = this.datasets.get(key);
    if (!dataset) {
      dataset = new Dataset(ctx.source, this.env, { collection: c, files });
      dataset.key = key;
      dataset.mirror = cid;
      this.datasets.set(key, dataset);
    }
    try {
      return await dataset.init(trace);
    } catch (error) {
      this.datasets.delete(key);
      throw error;
    }
  }

  /**
   * Handles a request for a virtual URL.
   *
   * @param {{method?: string, url: string, body?: any}} request
   * @param {AbortSignal|null} [signal] - Stops the request between its steps
   * @returns {Promise<{status: number, headers: object, data: any, trace: object}>}
   */
  async handle({ method = 'GET', url, body }, signal = null) {
    const trace = new Trace(method.toUpperCase(), url);
    trace.signal = signal;
    const t = this.translator();
    let res;
    try {
      res = await this.route(method.toUpperCase(), url, body, trace, t);
    } catch (error) {
      if (error instanceof ApiError) {
        const description = error.text ? await t(...error.text) : null;
        res = response(error.status, error.toJSON(description || error.message));
      }
      else {
        console.error(error);
        res = response(500, { code: 'InternalServerError', description: String(error?.message || error) });
      }
    }
    res.trace = trace.finish(res.status);
    return res;
  }

  async route(method, url, body, trace, t) {
    const parts = splitVirtualUrl(url);
    if (!parts) {
      throw notFound('Resource');
    }
    const { source } = parts;
    const segments = parts.path.split('/').filter(s => s.length > 0).map(s => decodeURIComponent(s));
    const params = Object.fromEntries(new URLSearchParams(parts.query));
    let dataset = await this.dataset(source, trace);
    const ctx = { dataset, source, url, trace, t };

    if (method !== 'GET' && !(method === 'POST' && segments.length === 1 && segments[0] === 'search')) {
      throw new ApiError(405, 'MethodNotAllowed', `${method} is not supported`);
    }
    const [first, cid, third, iid, ...rest] = segments;
    if (segments.length === 0) {
      return response(200, await this.landingPage(ctx));
    }
    if (rest.length > 0) {
      throw notFound('Resource');
    }
    if (dataset.kind === 'collections') {
      if (first !== 'collections' || cid === undefined || third === undefined) {
        return this.routeCollectionsFile(ctx, segments, params);
      }
      // The items, queryables and sortables of a Collection come from its collection-mirror assets
      dataset = await this.mirrorDataset(ctx, cid, trace);
      ctx.dataset = dataset;
    }
    switch (first) {
      case 'conformance':
        if (segments.length === 1) {
          return response(200, { conformsTo: conformance(dataset) });
        }
        break;
      case 'queryables':
        return response(200, this.schemaDocument(ctx, 'Queryables', queryableProperties(dataset), '/queryables'), 'application/schema+json');
      case 'sortables':
        return response(200, this.schemaDocument(ctx, 'Sortables', sortableProperties(dataset), '/sortables'), 'application/schema+json');
      case 'search': {
        let input = params;
        if (method === 'POST') {
          input = body && typeof body === 'object' ? body : JSON.parse(body || '{}');
        }
        return this.search(ctx, input, { method, path: '/search' });
      }
      case 'collections': {
        if (cid === undefined) {
          return response(200, await this.collectionList(ctx, params));
        }
        if (!dataset.hasCollection(cid)) {
          throw notFound(`Collection ${cid}`);
        }
        if (third === undefined) {
          return response(200, await this.collection(ctx, cid));
        }
        if (third === 'queryables' && iid === undefined) {
          return response(200, this.schemaDocument(ctx, 'Queryables', queryableProperties(dataset), `/collections/${enc(cid)}/queryables`), 'application/schema+json');
        }
        if (third === 'sortables' && iid === undefined) {
          return response(200, this.schemaDocument(ctx, 'Sortables', sortableProperties(dataset), `/collections/${enc(cid)}/sortables`), 'application/schema+json');
        }
        if (third === 'items') {
          if (iid === undefined) {
            return this.search(ctx, params, { method, path: `/collections/${enc(cid)}/items`, collectionId: cid });
          }
          return response(200, await this.item(ctx, cid, iid), GEOJSON);
        }
      }
    }
    throw notFound('Resource');
  }

  /**
   * Files with Collections and Catalogs (stac-geoparquet PR #52): only the Collections endpoints.
   */
  async routeCollectionsFile(ctx, segments, params) {
    const [first, cid] = segments;
    if (first === 'conformance' && segments.length === 1) {
      return response(200, { conformsTo: conformance(ctx.dataset) });
    }
    if (first === 'collections') {
      if (cid === undefined) {
        return response(200, await this.collectionList(ctx, params));
      }
      if (segments.length === 2) {
        if (!ctx.dataset.hasCollection(cid)) {
          throw notFound(`Collection ${cid}`);
        }
        return response(200, await this.collection(ctx, cid));
      }
    }
    throw notFound('Resource');
  }

  link(ctx, path) {
    return toVirtualUrl(ctx.source, path);
  }

  fileName(ctx) {
    const path = ctx.source.replace(/[?#].*$/, '');
    return decodeURIComponent(path.substring(path.lastIndexOf('/') + 1));
  }

  title(ctx) {
    if (ctx.dataset.sourceCollection) {
      return ctx.dataset.sourceCollection.title || ctx.dataset.sourceCollection.id;
    }
    // The file name without extension
    return this.fileName(ctx).replace(/\.(geo)?parquet$/i, '');
  }

  async description(ctx) {
    const { dataset } = ctx;
    if (dataset.sourceCollection) {
      return dataset.sourceCollection.description || '';
    }
    let text;
    if (dataset.kind === 'collections') {
      const count = dataset.collections.size;
      text = await ctx.t('stacGeoParquet.description.collections', { count }, count);
    }
    else {
      const count = dataset.schemaFile.numRows;
      text = await ctx.t('stacGeoParquet.description.items', { count }, count);
    }
    return text || '';
  }

  async landingPage(ctx) {
    const links = [
      { rel: 'self', href: this.link(ctx, '/'), type: JSON_TYPE },
      { rel: 'root', href: this.link(ctx, '/'), type: JSON_TYPE },
      { rel: 'data', href: this.link(ctx, '/collections'), type: JSON_TYPE },
      { rel: 'conformance', href: this.link(ctx, '/conformance'), type: JSON_TYPE }
    ];
    const collectionsFile = ctx.dataset.kind === 'collections';
    if (collectionsFile) {
      // Catalogs can only be linked if they have a location of their own
      for (const catalog of ctx.dataset.catalogs.values()) {
        const self = catalog.links.find(l => l?.rel === 'self' && typeof l.href === 'string');
        if (self) {
          links.push({ rel: 'child', href: new URL(self.href, ctx.source).toString(), type: JSON_TYPE, title: catalog.title || catalog.id });
        }
      }
    }
    else {
      links.push(
        { rel: 'search', href: this.link(ctx, '/search'), type: GEOJSON, method: 'GET' },
        { rel: 'search', href: this.link(ctx, '/search'), type: GEOJSON, method: 'POST' },
        { rel: QUERYABLES_REL, href: this.link(ctx, '/queryables'), type: 'application/schema+json' },
        { rel: SORTABLES_REL, href: this.link(ctx, '/sortables'), type: 'application/schema+json' }
      );
    }
    if (ctx.dataset.sourceCollection) {
      const title = await ctx.t('stacGeoParquet.links.sourceCollection');
      links.push({ rel: 'via', href: ctx.source, type: JSON_TYPE, ...(title ? { title } : {}) });
    }
    return {
      type: 'Catalog',
      stac_version: '1.1.0',
      id: 'stac-geoparquet',
      title: this.title(ctx),
      description: await this.description(ctx),
      conformsTo: conformance(ctx.dataset),
      links
    };
  }

  collectionLinks(ctx, cid) {
    const base = `/collections/${enc(cid)}`;
    const links = [
      { rel: 'self', href: this.link(ctx, base), type: JSON_TYPE },
      { rel: 'root', href: this.link(ctx, '/'), type: JSON_TYPE },
      { rel: 'parent', href: this.link(ctx, '/'), type: JSON_TYPE }
    ];
    if (ctx.dataset.kind !== 'collections') {
      links.push(
        { rel: 'items', href: this.link(ctx, `${base}/items`), type: GEOJSON },
        { rel: QUERYABLES_REL, href: this.link(ctx, `${base}/queryables`), type: 'application/schema+json' },
        { rel: SORTABLES_REL, href: this.link(ctx, `${base}/sortables`), type: 'application/schema+json' }
      );
    }
    return links;
  }

  async collection(ctx, cid) {
    const c = ctx.dataset.collections.get(cid);
    const links = Array.isArray(c.links) ? c.links.filter(l => l && typeof l.href === 'string') : [];
    const collectionsFile = ctx.dataset.kind === 'collections';
    // Queryables and sortables of the API the Collection comes from don't apply to the file
    const replaced = rel => !collectionsFile && (rel === QUERYABLES_REL || rel === SORTABLES_REL);
    // Members of a Collection from a file with Collections are kept, they are not served from the file
    const member = rel => collectionsFile && (rel === 'item' || rel === 'child');
    const own = links.filter(l => (!STRUCTURAL_RELS.has(l.rel) || member(l.rel)) && !replaced(l.rel));
    const self = links.find(l => l.rel === 'self');
    const base = collectionBase(c, ctx.source);
    const abs = l => ({ ...l, href: new URL(l.href, base).toString() });
    own.splice(0, own.length, ...own.map(abs));
    let assets = c.assets;
    if (assets && typeof assets === 'object') {
      assets = Object.fromEntries(Object.entries(assets).map(([key, a]) => [key, a && typeof a.href === 'string' ? abs(a) : a]));
    }
    if (self) {
      const title = self.title || await ctx.t('stacGeoParquet.links.originalCollection');
      own.push({ ...self, href: base, rel: 'alternate', ...(title ? { title } : {}) });
    }
    if (collectionsFile) {
      const items = links.find(l => l.rel === 'items');
      if (items) {
        own.push(abs(items));
      }
      else if (mirrorAssets(c, base).length > 0) {
        // Items that are only available in stac-geoparquet, served below this Collection
        const path = `/collections/${enc(cid)}`;
        own.splice(0, own.length, ...own.filter(l => l.rel !== QUERYABLES_REL && l.rel !== SORTABLES_REL));
        const title = await ctx.t('stacGeoParquet.links.items');
        own.push(
          { ...getVirtualItemsLink(c, base, title), href: this.link(ctx, `${path}/items`) },
          { rel: QUERYABLES_REL, href: this.link(ctx, `${path}/queryables`), type: 'application/schema+json' },
          { rel: SORTABLES_REL, href: this.link(ctx, `${path}/sortables`), type: 'application/schema+json' }
        );
      }
    }
    return { ...c, assets, links: [...this.collectionLinks(ctx, cid), ...own] };
  }

  /**
   * Collections with collection search (bbox, datetime, q) and paging, in memory.
   */
  async collectionList(ctx, params = {}) {
    const search = parseCollectionSearch(params);
    const all = [...ctx.dataset.collections.values()].filter(c => matchesCollection(c, search));
    const page = all.slice(search.offset, search.offset + search.limit);
    const links = [
      { rel: 'self', href: this.link(ctx, '/collections'), type: JSON_TYPE },
      { rel: 'root', href: this.link(ctx, '/'), type: JSON_TYPE },
      { rel: 'parent', href: this.link(ctx, '/'), type: JSON_TYPE }
    ];
    const pageLink = (rel, offset) => {
      const query = new URLSearchParams(params);
      query.set('token', toToken(offset));
      return { rel, href: `${this.link(ctx, '/collections')}?${query}`, type: JSON_TYPE };
    };
    if (search.offset + search.limit < all.length) {
      links.push(pageLink('next', search.offset + search.limit));
    }
    if (search.offset > 0) {
      links.push(pageLink('prev', Math.max(0, search.offset - search.limit)));
    }
    return {
      collections: await Promise.all(page.map(c => this.collection(ctx, c.id))),
      links,
      numberMatched: all.length,
      numberReturned: page.length
    };
  }

  schemaDocument(ctx, title, properties, path) {
    return {
      $schema: 'https://json-schema.org/draft/2019-09/schema',
      $id: this.link(ctx, path),
      type: 'object',
      title,
      properties,
      additionalProperties: false
    };
  }

  /**
   * @param {object} ctx
   * @param {object} item
   * @param {string|null} originalTitle - Title of the link to the original item
   * @param {string} fileUrl - The file the item was read from, relative hrefs are resolved against it if there's no self link
   */
  itemLinks(ctx, item, originalTitle, fileUrl) {
    const mirror = ctx.dataset.mirror;
    const cid = mirror ?? item.collection ?? [...ctx.dataset.collections.keys()][0];
    const original = item.links.find(l => l?.rel === 'self' && typeof l.href === 'string');
    let base = fileUrl;
    try {
      base = original ? new URL(original.href, fileUrl).toString() : fileUrl;
    } catch {
      // Invalid self link: relative hrefs are resolved against the file
    }
    absolutize(item, base);
    const own = item.links.filter(l => l && !STRUCTURAL_RELS.has(l.rel));
    if (original) {
      const title = original.title || originalTitle;
      own.push({ ...original, rel: 'alternate', type: original.type || GEOJSON, ...(title ? { title } : {}) });
    }
    const src = mirror === undefined ? ctx.dataset.sourceCollection : null;
    const collectionHref = src ? ctx.source : this.link(ctx, `/collections/${enc(cid)}`);
    const srcRoot = src?.links?.find(l => l?.rel === 'root')?.href;
    let rootHref = this.link(ctx, '/');
    if (src) {
      rootHref = srcRoot ? new URL(srcRoot, ctx.source).toString() : ctx.source;
    }
    item.links = [
      { rel: 'self', href: this.link(ctx, `/collections/${enc(cid)}/items/${enc(item.id)}`), type: GEOJSON },
      { rel: 'root', href: rootHref, type: JSON_TYPE },
      { rel: 'parent', href: collectionHref, type: JSON_TYPE },
      { rel: 'collection', href: collectionHref, type: JSON_TYPE },
      ...own
    ];
    if (!item.collection || mirror !== undefined) {
      item.collection = cid;
    }
    return item;
  }

  async findItem(dataset, cid, iid, trace) {
    // IDs are only unique within a Collection
    const known = dataset.collections.size === 1 ? dataset.idIndex.get(iid) : null;
    if (known) {
      trace.count('cacheHits');
      return known;
    }
    const search = { ids: [iid], collections: [cid], sortby: [] };
    const expression = toExpression(search, dataset.filtersByCollectionColumn());
    const state = new SearchState(dataset, expression, []);
    await trace.phase('search', () => state.ensure(1, trace, this.options));
    if (state.matches.length === 0) {
      throw notFound(`Item ${iid}`);
    }
    return state.matches[0];
  }

  async item(ctx, cid, iid) {
    const { dataset, trace } = ctx;
    const position = await this.findItem(dataset, cid, iid, trace);
    const originalTitle = await ctx.t('stacGeoParquet.links.originalItem');
    if (this.options.hydrateItems && !dataset.files[position[0]].whole) {
      const item = await trace.phase('hydrate', () => this.hydrateItem(dataset, position, iid, trace));
      if (item) {
        return this.itemLinks(ctx, item, originalTitle, dataset.files[position[0]].url);
      }
    }
    const [row] = await readPositions(dataset, [position], undefined, trace, this.options);
    if (String(row?.id) !== iid) {
      throw notFound(`Item ${iid}`);
    }
    return this.itemLinks(ctx, rowToItem(row), originalTitle, dataset.files[position[0]].url);
  }

  /**
   * Loads an item from its self link instead of reading the whole row, which is much less data
   * for files without page index. Returns null if that's not possible.
   */
  async hydrateItem(dataset, position, iid, trace) {
    const [row] = await readPositions(dataset, [position], ['id', 'links'], trace, this.options);
    if (String(row?.id) !== iid || !Array.isArray(row.links)) {
      return null;
    }
    const self = row.links.find(l => l?.rel === 'self' && typeof l.href === 'string');
    if (!self || !/^https?:/i.test(self.href)) {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.hydrateTimeout);
    trace.signal?.addEventListener('abort', () => controller.abort(), { once: true });
    try {
      trace.count('requests');
      const res = await this.fetch(self.href, { headers: { Accept: `${GEOJSON}, ${JSON_TYPE}` }, signal: controller.signal });
      if (!res.ok) {
        return null;
      }
      const item = await res.json();
      if (item?.type !== 'Feature' || String(item.id) !== iid) {
        return null;
      }
      trace.count('hydrated');
      if (!Array.isArray(item.links)) {
        item.links = [];
      }
      if (!item.links.some(l => l?.rel === 'self')) {
        item.links.push({ rel: 'self', href: self.href, type: GEOJSON });
      }
      return item;
    } catch {
      // CORS errors, timeouts, invalid JSON: the row is read instead
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async search(ctx, input, { method, path, collectionId }) {
    const { dataset, trace } = ctx;
    const queryables = queryableProperties(dataset);
    const search = parseSearch(input, { queryables, conformance: CQL2_CONFORMANCE });
    let collections = collectionId ? [collectionId] : search.collections;
    if (collections) {
      collections = collections.filter(c => dataset.hasCollection(c));
    }
    for (const s of search.sortby) {
      if (!(s.field in sortableProperties(dataset))) {
        throw new ApiError(400, 'BadRequest', `Sorting by ${s.field} is not supported`);
      }
    }
    const { offset, limit } = search;
    let matches = [];
    let more = false;
    let total;
    if (!collections || collections.length > 0) {
      const byCollection = Boolean(collections) && dataset.filtersByCollectionColumn();
      const expression = toExpression({ ...search, collections }, byCollection);
      const key = `${dataset.key}|${searchKey(search, collections)}`;
      let state = this.searches.get(key);
      if (state) {
        trace.count('cacheHits');
      }
      else {
        state = new SearchState(dataset, expression, search.sortby, search.bbox);
        this.searches.set(key, state);
      }
      await trace.phase('search', () => state.ensure(offset + limit + 1, trace, this.options));
      matches = state.matches.slice(offset, offset + limit);
      more = state.matches.length > offset + limit;
      total = state.total;
    }
    else {
      total = 0;
    }

    const partial = !dataset.files.every(f => f.whole);
    const columns = partial ? this.options.partialColumns : undefined;
    const rows = await readPositions(dataset, matches, columns, trace, this.options);
    const originalTitle = await ctx.t('stacGeoParquet.links.originalItem');
    const features = rows.map((row, i) => this.itemLinks(ctx, rowToItem(row, partial), originalTitle, dataset.files[matches[i][0]].url));

    const links = [{ rel: 'root', href: this.link(ctx, '/'), type: JSON_TYPE }];
    const page = (rel, newOffset) => {
      if (method === 'POST') {
        return { rel, href: this.link(ctx, path), type: GEOJSON, method: 'POST', body: { ...input, token: toToken(newOffset) } };
      }
      const query = new URLSearchParams(input);
      query.set('token', toToken(newOffset));
      return { rel, href: `${this.link(ctx, path)}?${query}`, type: GEOJSON };
    };
    if (more) {
      links.push(page('next', offset + limit));
    }
    if (offset > 0) {
      links.push(page('prev', Math.max(0, offset - limit)));
    }
    if (collectionId) {
      const href = dataset.sourceCollection && dataset.mirror === undefined ? ctx.source : this.link(ctx, `/collections/${enc(collectionId)}`);
      links.push({ rel: 'collection', href, type: JSON_TYPE });
    }
    const data = { type: 'FeatureCollection', features, links, numberReturned: features.length };
    if (typeof total === 'number') {
      data.numberMatched = total;
    }
    return response(200, data, GEOJSON, partial ? { [PARTIAL_HEADER]: 'true' } : {});
  }

}
