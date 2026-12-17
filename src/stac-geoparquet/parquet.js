// Parquet access through hyparquet: range reads with a shared LRU cache, metadata, statistics and rows.
import { parquetMetadata, parquetRead, parquetReadObjects, parquetSchema } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { ApiError } from './errors.js';
import { PersistentCache } from './persistent.js';
import { NO_TRACE } from './trace.js';

const FOOTER_FETCH = 512 * 1024;

// Headers that don't change what a request returns, they don't separate the caches
const NEUTRAL_HEADERS = /^(accept|accept-language)$/i;

/**
 * Error for a failed request to the source: authentication errors keep their status, so that users can log in.
 */
export function sourceError(url, status, detail = null) {
  if (status === 401 || status === 403) {
    return new ApiError(status, status === 401 ? 'Unauthorized' : 'Forbidden', `The source ${url} requires authentication (HTTP ${status})`);
  }
  return new ApiError(502, 'SourceUnavailable', detail || `The source ${url} can't be read (HTTP ${status})`);
}

function tooLarge(url, maxBytes) {
  const mb = Math.round(maxBytes / 1024 / 1024);
  return new ApiError(
    422, 'QueryTooExpensive',
    `The file ${url} can't be read in parts and is larger than ${mb} MB`,
    ['stacGeoParquet.errors.tooLarge', { file: url, mb }]
  );
}

/**
 * Reads a response body, but at most maxBytes of it (after decoding).
 */
async function readLimited(res, url, maxBytes) {
  if (!res.body || !Number.isFinite(maxBytes)) {
    return res.arrayBuffer();
  }
  const reader = res.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    length += value.length;
    if (length > maxBytes) {
      reader.cancel().catch(() => {});
      throw tooLarge(url, maxBytes);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes.buffer;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

const parsers = {
  // hyparquet decodes all byte arrays as UTF-8 by default, also binary data such as WKB in proj:geometry.
  // Byte arrays that are no valid UTF-8 stay bytes.
  stringFromBytes: bytes => {
    try {
      return utf8.decode(bytes);
    } catch {
      return bytes;
    }
  }
};

const msParsers = {
  ...parsers,
  timestampFromMilliseconds: v => Number(v),
  timestampFromMicroseconds: v => Number(v / 1000n),
  timestampFromNanoseconds: v => Number(v / 1000000n)
};

/**
 * Byte ranges shared by all reads, least recently used ranges are dropped first.
 */
export class RangeCache {

  constructor(maxBytes) {
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.entries = new Map();
  }

  get(key) {
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.entries.set(key, entry);
    }
    return entry;
  }

  set(key, promise, size) {
    this.entries.set(key, { promise, size });
    this.bytes += size;
    for (const [k, e] of this.entries) {
      if (this.bytes <= this.maxBytes) {
        break;
      }
      this.entries.delete(k);
      this.bytes -= e.size;
    }
  }

  delete(key) {
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.bytes -= entry.size;
    }
  }

}

function describe(node) {
  const el = node.element;
  const logical = el.logical_type?.type;
  if (logical === 'LIST' || el.converted_type === 'LIST') {
    const element = node.children[0]?.children?.[0] ?? node.children[0];
    return { kind: 'array', items: element ? describe(element) : { kind: 'unknown' } };
  }
  if (logical === 'MAP' || el.converted_type === 'MAP' || el.converted_type === 'MAP_KEY_VALUE') {
    return { kind: 'object' };
  }
  if (node.children.length > 0) {
    return { kind: 'object', fields: node.children.map(c => c.element.name) };
  }
  if (logical === 'TIMESTAMP' || el.converted_type === 'TIMESTAMP_MILLIS' || el.converted_type === 'TIMESTAMP_MICROS') {
    return { kind: 'datetime' };
  }
  if (logical === 'DATE' || el.converted_type === 'DATE') {
    return { kind: 'date' };
  }
  if (logical === 'GEOMETRY' || logical === 'GEOGRAPHY') {
    return { kind: 'geometry' };
  }
  switch (el.type) {
    case 'BOOLEAN':
      return { kind: 'boolean' };
    case 'INT32':
    case 'INT64':
    case 'INT96':
      return { kind: 'integer' };
    case 'FLOAT':
    case 'DOUBLE':
      return { kind: 'number' };
    case 'BYTE_ARRAY':
    case 'FIXED_LEN_BYTE_ARRAY':
      if (logical === 'STRING' || el.converted_type === 'UTF8' || logical === 'ENUM' || el.converted_type === 'ENUM') {
        return { kind: 'string' };
      }
      if (logical === 'JSON' || el.converted_type === 'JSON') {
        return { kind: 'json' };
      }
      return { kind: 'binary' };
    default:
      return { kind: 'unknown' };
  }
}

function statValue(v) {
  if (v instanceof Date) {
    return v.getTime();
  }
  if (typeof v === 'bigint') {
    return Number(v);
  }
  return v;
}

export class ParquetFile {

  constructor(url, io, options) {
    this.url = url;
    this.io = io;
    this.options = options;
    this.byteLength = null;
    this.metadata = null;
    this.whole = null;
  }

  async open(trace = NO_TRACE) {
    // Cached data is only reused with the same credentials
    this.scope = await this.io.scope(this.url);
    const stat = await this.io.stat(this.url, trace);
    // Footers and small files are kept across page loads while the file doesn't change,
    // but not if they were loaded with credentials or the server doesn't allow it
    this.persistable = this.scope === '' && stat.cacheable;
    const key = stat.version ? `${this.url}|${stat.length}|${stat.version}` : null;
    let encoded = stat.encoded;
    if (encoded && stat.length > this.options.maxBytesPerRequest) {
      throw tooLarge(this.url, this.options.maxBytesPerRequest);
    }
    if (!encoded) {
      this.byteLength = stat.length;
      try {
        await this.readMetadata(key, trace);
      } catch (error) {
        // The server may compress the file without exposing Content-Encoding, then the ranges refer to the compressed data
        if (!(error instanceof ApiError) || error.code !== 'UnsupportedSource' || stat.length > this.options.maxBytesPerRequest) {
          throw error;
        }
        encoded = true;
      }
    }
    if (encoded) {
      // Ranges of compressed responses refer to the compressed data, so the file can only be read as a whole
      this.whole = await this.persisted('decoded', key, () => this.io.fetchAll(this.url, trace), trace);
      this.byteLength = this.whole.byteLength;
      this.checkMagic(this.whole);
      this.metadata = parquetMetadata(this.whole);
    }
    const schema = parquetSchema(this.metadata);
    this.columns = new Map(schema.children.map(node => [node.element.name, describe(node)]));
    this.numRows = Number(this.metadata.num_rows);
    this.kv = Object.fromEntries((this.metadata.key_value_metadata || []).map(kv => [kv.key, kv.value]));
    let rowStart = 0;
    this.groups = this.metadata.row_groups.map((rg, index) => {
      const rows = Number(rg.num_rows);
      const stats = {};
      for (const chunk of rg.columns) {
        const md = chunk.meta_data;
        const s = md?.statistics;
        if (!md || !s) {
          continue;
        }
        const min = s.min_value ?? s.min;
        const max = s.max_value ?? s.max;
        stats[md.path_in_schema.join('.')] = {
          min: statValue(min),
          max: statValue(max),
          nullCount: s.null_count === undefined ? undefined : Number(s.null_count)
        };
      }
      // Columns with offset index can be read page by page, others only as complete column chunks
      const offsetIndex = new Set(rg.columns.filter(c => c.offset_index_offset !== undefined).map(c => c.meta_data?.path_in_schema[0]));
      // Compressed bytes per top-level column
      const sizes = {};
      for (const c of rg.columns) {
        const name = c.meta_data?.path_in_schema[0];
        if (name) {
          sizes[name] = (sizes[name] || 0) + Number(c.meta_data.total_compressed_size);
        }
      }
      const group = { index, rowStart, rowEnd: rowStart + rows, stats, offsetIndex, sizes };
      rowStart += rows;
      return group;
    });
    return this;
  }

  hasColumn(name) {
    return this.columns.has(name);
  }

  async persisted(type, key, read, trace) {
    if (!this.persistable) {
      return read();
    }
    const hit = await this.io.persistent.get(type, key);
    if (hit) {
      trace.count('persistentHits');
      return hit;
    }
    const buffer = await read();
    // Large files that the server compressed for the transfer are only kept for the page
    if (buffer.byteLength <= this.options.wholeFileBytes) {
      this.io.persistent.put(type, key, buffer);
    }
    return buffer;
  }

  async readMetadata(key, trace) {
    if (this.byteLength <= this.options.wholeFileBytes) {
      // Small files are read at once, all requests are served from memory
      this.whole = await this.persisted('file', key, () => this.fetchRange(0, this.byteLength, trace), trace);
      this.checkMagic(this.whole);
      this.metadata = parquetMetadata(this.whole);
    }
    else {
      const footer = await this.persisted('footer', key, () => trace.phase('footer', () => this.readFooter(trace)), trace);
      this.metadata = parquetMetadata(footer);
    }
  }

  checkMagic(buffer) {
    const text = (start) => String.fromCharCode(...new Uint8Array(buffer, start, 4));
    if (buffer.byteLength < 12 || text(0) !== 'PAR1' || text(buffer.byteLength - 4) !== 'PAR1') {
      this.whole = null;
      throw new ApiError(422, 'UnsupportedSource', `${this.url} is not a Parquet file`);
    }
  }

  /**
   * Reads the end of the file with the metadata: the last 512 KB, and more if the metadata is larger.
   */
  async readFooter(trace) {
    const size = Math.min(FOOTER_FETCH, this.byteLength);
    let tail = await this.fetchRange(this.byteLength - size, this.byteLength, trace);
    const view = new DataView(tail);
    const magic = String.fromCharCode(...new Uint8Array(tail, tail.byteLength - 4, 4));
    if (tail.byteLength < 8 || magic !== 'PAR1') {
      throw new ApiError(422, 'UnsupportedSource', `${this.url} is not a Parquet file`);
    }
    const needed = view.getUint32(tail.byteLength - 8, true) + 8;
    if (needed > this.byteLength) {
      throw new ApiError(422, 'UnsupportedSource', `${this.url} is not a valid Parquet file`);
    }
    if (needed > this.options.maxBytesPerRequest) {
      const mb = Math.round(this.options.maxBytesPerRequest / 1024 / 1024);
      throw new ApiError(
        422, 'QueryTooExpensive',
        `The metadata of the file ${this.url} is larger than ${mb} MB`,
        ['stacGeoParquet.errors.metadataTooLarge', { file: this.url, mb }]
      );
    }
    if (needed > tail.byteLength) {
      const head = await this.fetchRange(this.byteLength - needed, this.byteLength - size, trace);
      const merged = new Uint8Array(needed);
      merged.set(new Uint8Array(head), 0);
      merged.set(new Uint8Array(tail), head.byteLength);
      tail = merged.buffer;
    }
    return tail.slice(tail.byteLength - needed);
  }

  fetchRange(start, end, trace) {
    const key = `${this.scope}|${this.url}#${start}-${end}`;
    const cache = this.io.cache;
    const hit = cache.get(key);
    if (hit) {
      trace.count('cacheHits');
      return hit.promise;
    }
    const promise = new Promise((resolve, reject) => {
      this.batch = this.batch || [];
      this.batch.push({ start, end, resolve, reject, trace });
      if (this.batch.length === 1) {
        // Ranges requested at the same time are fetched together
        setTimeout(() => this.flush(), 0);
      }
    });
    cache.set(key, promise, end - start);
    promise.catch(() => cache.delete(key));
    return promise;
  }

  /**
   * Fetches the pending ranges, ranges that are close to each other with one request
   * (fewer round trips, e.g. for single rows read through the offset index).
   */
  flush() {
    const pending = this.batch.sort((a, b) => a.start - b.start);
    this.batch = [];
    const groups = [];
    for (const r of pending) {
      const last = groups[groups.length - 1];
      if (last && r.start - last.end <= this.options.coalesceGap && Math.max(last.end, r.end) - last.start <= this.options.coalesceMax) {
        last.end = Math.max(last.end, r.end);
        last.ranges.push(r);
      }
      else {
        groups.push({ start: r.start, end: r.end, ranges: [r] });
      }
    }
    for (const g of groups) {
      this.io.fetchRange(this.url, g.start, g.end, g.ranges[0].trace).then(buffer => {
        for (const r of g.ranges) {
          r.resolve(buffer.slice(r.start - g.start, r.end - g.start));
        }
      }, error => {
        for (const r of g.ranges) {
          r.reject(error);
        }
      });
    }
  }

  asyncBuffer(trace = NO_TRACE) {
    return {
      byteLength: this.byteLength,
      slice: (start, end = this.byteLength) => {
        if (this.whole) {
          return this.whole.slice(start, end);
        }
        return this.fetchRange(start, end, trace);
      }
    };
  }

  readOptions(trace) {
    return { file: this.asyncBuffer(trace), metadata: this.metadata, compressors, parsers, useOffsetIndex: true };
  }

  /**
   * Reads rows as objects. Columns that don't exist are ignored.
   */
  readRows(rowStart, rowEnd, columns, trace = NO_TRACE) {
    const cols = columns ? columns.filter(c => this.columns.has(c)) : undefined;
    trace.count('rowGroupsRead', this.groups.filter(g => g.rowStart < rowEnd && g.rowEnd > rowStart).length);
    return trace.phase('read', () => parquetReadObjects({ ...this.readOptions(trace), columns: cols, rowStart, rowEnd }));
  }

  /**
   * Reads one top-level column of a row range, timestamps as milliseconds.
   */
  async readColumn(name, rowStart, rowEnd, trace = NO_TRACE) {
    const values = new Array(rowEnd - rowStart);
    await trace.phase('read', () => parquetRead({
      ...this.readOptions(trace),
      columns: [name],
      rowStart,
      rowEnd,
      parsers: msParsers,
      onChunk: ({ columnData, rowStart: chunkStart }) => {
        for (let i = 0; i < columnData.length; i++) {
          const row = chunkStart + i;
          if (row >= rowStart && row < rowEnd) {
            values[row - rowStart] = columnData[i];
          }
        }
      }
    }));
    return values;
  }

}

/**
 * Network access for Parquet files: byte length and ranges, through the given fetch.
 */
export function createIO(fetchFn, cacheBytes, persistentEntries = 0, prepare = null, maxBytes = Infinity) {
  return {
    cache: new RangeCache(cacheBytes),
    persistent: new PersistentCache(persistentEntries),
    /**
     * The credentials used for a URL as a string, empty without credentials.
     */
    async scope(url) {
      if (!prepare) {
        return '';
      }
      const p = await prepare(url);
      const headers = Object.entries(p?.headers || {}).filter(([name]) => !NEUTRAL_HEADERS.test(name)).sort();
      if ((!p?.url || p.url === url) && headers.length === 0) {
        return '';
      }
      return JSON.stringify([p.url, headers]);
    },
    /**
     * Size of a file, its version (ETag or Last-Modified, if the server exposes them)
     * and whether it's compressed for the transfer (if the server exposes Content-Encoding).
     */
    async stat(url, trace) {
      const lengthOf = res => {
        const length = Number(res.headers.get('Content-Length'));
        const encoding = res.headers.get('Content-Encoding');
        const encoded = Boolean(encoding) && encoding !== 'identity';
        const cacheable = !/no-store|private/i.test(res.headers.get('Cache-Control') || '');
        return res.ok && Number.isFinite(length) && length > 0 ? { length, encoded, cacheable, version: res.headers.get('ETag') || res.headers.get('Last-Modified') } : null;
      };
      let status = null;
      try {
        trace.count('requests');
        const res = await fetchFn(url, { method: 'HEAD' });
        status = res.status;
        if (status === 401 || status === 403) {
          throw sourceError(url, status);
        }
        const length = lengthOf(res);
        if (length) {
          return length;
        }
      } catch (error) {
        if (error instanceof ApiError) {
          throw error;
        }
        // Some servers answer HEAD requests without CORS headers (e.g. S3 buckets that only allow GET)
      }
      // Fall back to a GET request that is aborted after the headers
      const controller = new AbortController();
      trace.count('requests');
      try {
        const res = await fetchFn(url, { signal: controller.signal });
        status = res.status;
        const length = lengthOf(res);
        controller.abort();
        if (length) {
          return length;
        }
      } catch (error) {
        if (error?.name !== 'AbortError') {
          throw sourceError(url, null, `The file ${url} can't be read: ${error.message}`);
        }
      }
      if (status && status >= 400) {
        throw sourceError(url, status);
      }
      throw sourceError(url, null, `The size of ${url} is unknown`);
    },
    async fetchAll(url, trace) {
      trace.count('requests');
      // Not from the HTTP cache, which may return the bytes of earlier range requests
      const res = await fetchFn(url, { cache: 'no-store' });
      if (!res.ok) {
        throw sourceError(url, res.status);
      }
      const buffer = await readLimited(res, url, maxBytes);
      trace.count('bytes', buffer.byteLength);
      return buffer;
    },
    async fetchRange(url, start, end, trace) {
      trace.count('requests');
      const res = await fetchFn(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
      if (!res.ok) {
        throw sourceError(url, res.status);
      }
      if (res.status === 200) {
        // The server ignored the Range header and sends the whole file, which is only read if it's small enough
        const length = Number(res.headers.get('Content-Length'));
        if (!(length > 0) || length > maxBytes) {
          res.body?.cancel().catch(() => {});
          throw tooLarge(url, maxBytes);
        }
      }
      // The body may be larger than its Content-Length if the server compresses it
      const buffer = res.status === 200 ? await readLimited(res, url, maxBytes) : await res.arrayBuffer();
      trace.count('bytes', buffer.byteLength);
      if (res.status === 200 && buffer.byteLength > end - start) {
        // The server ignored the Range header
        return buffer.slice(start, end);
      }
      return buffer;
    }
  };
}
