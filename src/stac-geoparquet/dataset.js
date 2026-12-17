// A dataset is what a virtual API serves: one stac-geoparquet file, or a STAC Collection whose parquet assets hold the items.
import { getItemParquetAssets } from './assets.js';
import { rowToCollection } from './convert.js';
import { ApiError } from './errors.js';
import { tooExpensive } from './query.js';
import { ParquetFile } from './parquet.js';
import { NO_TRACE } from './trace.js';

let nextId = 1;

function fileName(url) {
  const path = url.replace(/[?#].*$/, '').replace(/\/+$/, '');
  return decodeURIComponent(path.substring(path.lastIndexOf('/') + 1));
}

function parseJson(value) {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export class Dataset {

  /**
   * @param {string} source
   * @param {object} env
   * @param {{collection: object, files: Array<string>}|null} [preset] - A Collection with its parquet files, e.g. from a file with Collections
   */
  constructor(source, env, preset = null) {
    this.source = source;
    this.env = env;
    this.preset = preset;
    this.id = nextId++;
    this.files = [];
    this.sourceCollection = null;
    this.collections = null;
    this.idIndex = new Map();
    this.ready = null;
  }

  init(trace = NO_TRACE) {
    if (!this.ready) {
      this.ready = this.load(trace).catch(error => {
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  async load(trace) {
    const kind = this.preset ? 'preset' : await trace.phase('detect', () => this.env.sniff(this.source, trace));
    let urls;
    if (kind === 'preset') {
      this.sourceCollection = this.preset.collection;
      urls = this.preset.files;
    }
    else if (kind === 'parquet') {
      urls = [this.source];
    }
    else {
      const json = await trace.phase('source', () => this.env.fetchJson(this.source, trace));
      if (json?.type !== 'Collection') {
        throw new ApiError(422, 'UnsupportedSource', 'The source is neither a stac-geoparquet file nor a STAC Collection');
      }
      urls = getItemParquetAssets(json, this.source);
      if (urls.length === 0) {
        throw new ApiError(422, 'UnsupportedSource', `The Collection ${json.id} has no stac-geoparquet assets that can be read`);
      }
      this.sourceCollection = json;
    }
    this.files = urls.map(url => new ParquetFile(url, this.env.io, this.env.options));
    // The first file is always needed for the schema
    const first = await this.file(0, trace);
    // Files with Collections and Catalogs have the required column "content" (stac-geoparquet PR #52),
    // files with Items have none
    this.kind = first.hasColumn('content') && !this.typeIsFeature(first) ? 'collections' : 'items';
    if (this.kind === 'collections') {
      await this.loadCollectionRows(trace);
    }
    else {
      await this.loadCollections(trace);
    }
    return this;
  }

  /**
   * Whether the statistics of the type column say that all rows are Items (which may have a content property).
   */
  typeIsFeature(file) {
    return file.groups.length > 0 && file.groups.every(g => g.stats.type?.min === 'Feature' && g.stats.type?.max === 'Feature');
  }

  /**
   * Reads all Collections (and Catalogs) of a Collections and Catalogs file, they are kept in memory.
   */
  async loadCollectionRows(trace) {
    const collections = new Map();
    const catalogs = new Map();
    for (let i = 0; i < this.files.length; i++) {
      // eslint-disable-next-line no-await-in-loop
      const file = await this.file(i, trace);
      if (!file.whole && file.byteLength > this.env.options.maxBytesPerRequest) {
        throw tooExpensive(this.env.options);
      }
      // eslint-disable-next-line no-await-in-loop
      const rows = await file.readRows(0, file.numRows, undefined, trace);
      for (const row of rows) {
        const obj = rowToCollection(row);
        if (typeof obj.id !== 'string') {
          continue;
        }
        if (obj.type === 'Catalog') {
          catalogs.set(obj.id, obj);
        }
        else {
          collections.set(obj.id, { ...obj, type: 'Collection' });
        }
      }
    }
    this.collections = collections;
    this.catalogs = catalogs;
  }

  /**
   * Returns the opened file at the index.
   */
  file(index, trace = NO_TRACE) {
    const file = this.files[index];
    if (!file.opening) {
      file.opening = file.open(trace).catch(error => {
        file.opening = null;
        throw error;
      });
    }
    return file.opening;
  }

  get schemaFile() {
    return this.files[0];
  }

  /**
   * Collections in a deterministic order:
   * the source Collection, the Collections in the file metadata, the values of the collection column,
   * or a Collection named after the file.
   */
  async loadCollections(trace) {
    const file = this.schemaFile;
    const map = new Map();
    if (this.sourceCollection) {
      map.set(this.sourceCollection.id, { ...this.sourceCollection });
    }
    else {
      const meta = parseJson(file.kv['stac-geoparquet']);
      if (meta && typeof meta === 'object') {
        if (meta.collections && typeof meta.collections === 'object') {
          for (const [id, c] of Object.entries(meta.collections)) {
            map.set(id, { ...c, id });
          }
        }
        else if (meta.collection && typeof meta.collection === 'object' && meta.collection.id) {
          map.set(meta.collection.id, { ...meta.collection });
        }
      }
      if (map.size === 0) {
        for (const id of await this.collectionColumnValues(trace)) {
          map.set(id, this.synthesizeCollection(id));
        }
        if (map.size === 1) {
          // The Collection the items link to, if it can be loaded
          const [id] = map.keys();
          const linked = await trace.phase('collection', () => this.linkedCollection(id, trace));
          if (linked) {
            map.set(id, linked);
          }
        }
      }
      if (map.size === 0) {
        const id = fileName(this.source).replace(/\.(geo)?parquet$/i, '') || 'items';
        map.set(id, this.synthesizeCollection(id));
      }
    }
    this.collections = map;
  }

  /**
   * Loads the Collection from the collection link of the first item, if reading the link is cheap:
   * the file is read completely, the links column has an offset index or is small.
   */
  async linkedCollection(id, trace) {
    const file = this.schemaFile;
    const g = file.groups[0];
    if (!g || !file.hasColumn('links')) {
      return null;
    }
    if (!file.whole && !g.offsetIndex.has('links') && (g.sizes.links ?? Infinity) > this.env.options.linkedCollectionBytes) {
      return null;
    }
    try {
      const [row] = await file.readRows(0, 1, ['links', 'collection'], trace);
      if (row?.collection !== undefined && row.collection !== id) {
        return null;
      }
      const links = Array.isArray(row?.links) ? row.links : [];
      const link = links.find(l => l?.rel === 'collection' && typeof l.href === 'string');
      const self = links.find(l => l?.rel === 'self' && typeof l.href === 'string');
      if (!link) {
        return null;
      }
      const url = new URL(link.href, self ? new URL(self.href, this.source) : this.source).toString();
      const timeout = new Promise(resolve => {
        setTimeout(() => resolve(null), this.env.options.hydrateTimeout);
      });
      const json = await Promise.race([this.env.fetchJson(url, trace), timeout]);
      if (json?.type !== 'Collection' || json.id !== id) {
        return null;
      }
      if (!Array.isArray(json.links)) {
        json.links = [];
      }
      if (!json.links.some(l => l?.rel === 'self')) {
        json.links.push({ rel: 'self', href: url, type: 'application/json' });
      }
      return json;
    } catch {
      // CORS, network or invalid JSON: the Collection is created from the file
      return null;
    }
  }

  async collectionColumnValues(trace) {
    const file = this.schemaFile;
    if (!file.hasColumn('collection')) {
      return [];
    }
    const values = new Set();
    let complete = true;
    for (const g of file.groups) {
      const s = g.stats.collection;
      if (s && typeof s.min === 'string' && s.min === s.max) {
        values.add(s.min);
      }
      else {
        complete = false;
      }
    }
    if (!complete) {
      // Mixed collections in a row group: read the column (usually dictionary encoded and small)
      const bytes = file.whole ? 0 : file.groups.reduce((sum, g) => sum + (g.sizes.collection || 0), 0);
      if (bytes > this.env.options.maxBytesPerRequest) {
        throw tooExpensive(this.env.options);
      }
      values.clear();
      const column = await file.readColumn('collection', 0, file.numRows, trace);
      for (const v of column) {
        if (typeof v === 'string') {
          values.add(v);
        }
      }
    }
    return [...values].sort();
  }

  /**
   * Creates a Collection from what the file contains: the ID and the extents from the metadata and statistics.
   * Nothing is made up: the required description stays empty, there's no license.
   */
  synthesizeCollection(id) {
    const file = this.schemaFile;
    const range = (key, combine) => {
      let min, max;
      for (const g of file.groups) {
        const s = g.stats[key];
        if (s?.min === undefined || s?.max === undefined || typeof s.min !== 'number') {
          return null;
        }
        min = min === undefined ? s.min : Math.min(min, s.min);
        max = max === undefined ? s.max : Math.max(max, s.max);
      }
      return min === undefined ? null : combine(min, max);
    };
    let bbox = null;
    const geo = parseJson(file.kv.geo);
    const primary = geo?.columns?.[geo.primary_column];
    if (Array.isArray(primary?.bbox) && primary.bbox.length >= 4) {
      bbox = primary.bbox;
    }
    else {
      let x0 = range('bbox.xmin', (min) => min);
      const y0 = range('bbox.ymin', (min) => min);
      let x1 = range('bbox.xmax', (min, max) => max);
      const y1 = range('bbox.ymax', (min, max) => max);
      // Boxes that cross the antimeridian (xmin > xmax) may exist if an xmin is larger than an xmax
      if (file.groups.some(g => !(g.stats['bbox.xmin']?.max <= g.stats['bbox.xmax']?.min))) {
        x0 = -180;
        x1 = 180;
      }
      if ([x0, y0, x1, y1].every(v => typeof v === 'number')) {
        bbox = [x0, y0, x1, y1];
      }
    }
    // Instants and intervals may be mixed, the extent covers both
    const bound = (keys, pick, combine) => {
      let result;
      for (const g of file.groups) {
        const values = keys.map(k => g.stats[k]?.[pick]).filter(v => typeof v === 'number');
        if (values.length === 0) {
          return null;
        }
        const v = combine(...values);
        result = result === undefined ? v : combine(result, v);
      }
      return result ?? null;
    };
    const start = bound(['datetime', 'start_datetime'], 'min', Math.min);
    const end = bound(['datetime', 'end_datetime'], 'max', Math.max);
    const iso = t => (typeof t === 'number' ? new Date(t).toISOString() : null);
    return {
      type: 'Collection',
      stac_version: '1.1.0',
      id,
      description: '',
      extent: {
        spatial: { bbox: [bbox || [-180, -90, 180, 90]] },
        temporal: { interval: [[iso(start), iso(end)]] }
      },
      links: []
    };
  }

  /**
   * Whether the items of a collection are in the dataset.
   */
  hasCollection(id) {
    return this.collections.has(id);
  }

  /**
   * Whether rows need to be filtered by the collection column:
   * only if there's such a column and more than one collection.
   */
  filtersByCollectionColumn() {
    return !this.sourceCollection && this.collections.size > 1 && this.schemaFile.hasColumn('collection');
  }

}
