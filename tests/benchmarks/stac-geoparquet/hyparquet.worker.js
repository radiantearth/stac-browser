import { asyncBufferFromUrl, cachedAsyncBuffer, parquetMetadataAsync, parquetQuery, parquetRead, parquetReadObjects, parquetScan, parquetSchema } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { rowToItem } from './convert.js';

const counter = { requests: 0, bytes: 0 };

async function countingFetch(url, init = {}) {
  counter.requests++;
  const res = await fetch(url, init);
  if (init.method === 'HEAD') {
    return res;
  }
  const buffer = await res.arrayBuffer();
  counter.bytes += buffer.byteLength;
  return new Response(buffer, { status: res.status, statusText: res.statusText, headers: res.headers });
}

const msParsers = {
  timestampFromMilliseconds: v => Number(v),
  timestampFromMicroseconds: v => Number(v / 1000n),
  timestampFromNanoseconds: v => Number(v / 1000000n)
};

let ctx = null;

// HEAD, or GET aborted after the headers for servers that don't allow HEAD via CORS
async function byteLength(url) {
  // Plain fetch, the counting fetch would read the whole body
  const fetchFn = fetch;
  counter.requests++;
  try {
    const res = await fetchFn(url, { method: 'HEAD' });
    if (res.ok && Number(res.headers.get('Content-Length')) > 0) {
      return Number(res.headers.get('Content-Length'));
    }
  } catch {
    // fall back to GET
  }
  const controller = new AbortController();
  const res = await fetchFn(url, { signal: controller.signal });
  const length = Number(res.headers.get('Content-Length'));
  controller.abort();
  return length;
}

async function open(url, fetchFn) {
  const raw = await asyncBufferFromUrl({ url, fetch: fetchFn, byteLength: await byteLength(url) });
  const file = cachedAsyncBuffer(raw);
  const metadata = await parquetMetadataAsync(file);
  const schema = parquetSchema(metadata);
  const columns = schema.children.map(c => c.element.name);
  const bboxNode = schema.children.find(c => c.element.name === 'bbox');
  const bboxKind = !bboxNode ? 'none' : bboxNode.children.some(c => c.element.name === 'xmin') ? 'struct' : 'list';
  const groups = [];
  let start = 0;
  for (const rg of metadata.row_groups) {
    const rows = Number(rg.num_rows);
    groups.push({ rowStart: start, rowEnd: start + rows });
    start += rows;
  }
  const dtColumn = columns.includes('datetime') ? 'datetime' : columns.includes('start_datetime') ? 'start_datetime' : null;
  return { url, file, metadata, columns, bboxKind, groups, dtColumn, numRows: Number(metadata.num_rows) };
}

function lightColumns() {
  return ['id', 'collection', ctx.dtColumn, 'bbox'].filter(c => c && ctx.columns.includes(c));
}

const base = () => ({ file: ctx.file, metadata: ctx.metadata, compressors, useOffsetIndex: true });

function bboxFilter([minx, miny, maxx, maxy]) {
  return { $and: [
    { 'bbox.xmin': { $lte: maxx } }, { 'bbox.xmax': { $gte: minx } },
    { 'bbox.ymin': { $lte: maxy } }, { 'bbox.ymax': { $gte: miny } }
  ] };
}

function intersectsListBbox(b, [minx, miny, maxx, maxy]) {
  return Array.isArray(b) && b[0] <= maxx && b[2] >= minx && b[1] <= maxy && b[3] >= miny;
}

// Scans row group by row group (in file order) until `limit` rows match
async function scanUntil(columns, predicate, limit) {
  const out = [];
  for (const g of ctx.groups) {
    const rows = await parquetReadObjects({ ...base(), columns, rowStart: g.rowStart, rowEnd: g.rowEnd });
    for (const row of rows) {
      if (predicate(row)) {
        out.push(row);
        if (out.length >= limit) {
          return out;
        }
      }
    }
  }
  return out;
}

const scenarios = {
  async open({ url }) {
    ctx = await open(url, countingFetch);
    return { rows: ctx.numRows, rowGroups: ctx.groups.length, bboxKind: ctx.bboxKind };
  },
  async page1Light({ limit }) {
    const rows = await parquetReadObjects({ ...base(), columns: lightColumns(), rowStart: 0, rowEnd: limit });
    return rows.map(r => rowToItem(r));
  },
  async page5Light({ limit }) {
    const rows = await parquetReadObjects({ ...base(), columns: lightColumns(), rowStart: 4 * limit, rowEnd: 5 * limit });
    return rows.map(r => rowToItem(r));
  },
  async page1LightGeom({ limit }) {
    const rows = await parquetReadObjects({ ...base(), columns: [...lightColumns(), 'geometry'], rowStart: 0, rowEnd: limit });
    return rows.map(r => rowToItem(r));
  },
  async page1Full({ limit }) {
    const rows = await parquetReadObjects({ ...base(), rowStart: 0, rowEnd: limit });
    return rows.map(r => rowToItem(r));
  },
  async itemByRow({ midRow }) {
    const rows = await parquetReadObjects({ ...base(), rowStart: midRow, rowEnd: midRow + 1 });
    return rows.map(r => rowToItem(r));
  },
  async itemById({ midId }) {
    const scan = await parquetScan({ file: ctx.file, metadata: ctx.metadata, compressors, columns: ['id'], pruningFilter: { id: { $eq: midId } }, useBloomFilters: true, usePageIndex: true });
    for (const range of scan.ranges) {
      const ids = await scan.readColumn({ column: 'id', rowStart: range.rowStart, rowEnd: range.rowEnd });
      const i = Array.prototype.indexOf.call(ids, midId);
      if (i >= 0) {
        const row = range.rowStart + i;
        const rows = await parquetReadObjects({ ...base(), rowStart: row, rowEnd: row + 1 });
        return rows.map(r => rowToItem(r));
      }
    }
    return [];
  },
  async searchBbox({ limit, bbox }) {
    let rows;
    if (ctx.bboxKind === 'struct') {
      rows = await parquetQuery({ ...base(), usePageIndex: true, columns: lightColumns(), filter: bboxFilter(bbox), rowStart: 0, rowEnd: limit });
    }
    else if (ctx.bboxKind === 'list') {
      rows = await scanUntil(lightColumns(), r => intersectsListBbox(r.bbox, bbox), limit);
    }
    else {
      throw new Error('No bbox column');
    }
    return rows.map(r => rowToItem(r));
  },
  async searchDatetime({ limit, datetime }) {
    const [start, end] = datetime.map(d => new Date(d));
    const rows = await parquetQuery({ ...base(), usePageIndex: true, columns: lightColumns(), filter: { [ctx.dtColumn]: { $gte: start, $lte: end } }, rowStart: 0, rowEnd: limit });
    return rows.map(r => rowToItem(r));
  },
  async searchCloud({ limit }) {
    if (!ctx.columns.includes('eo:cloud_cover')) {
      throw new Error('No eo:cloud_cover column');
    }
    const rows = await parquetQuery({ ...base(), usePageIndex: true, columns: [...lightColumns(), 'eo:cloud_cover'], filter: { 'eo:cloud_cover': { $lt: 10 } }, rowStart: 0, rowEnd: limit });
    return rows.map(r => rowToItem(r));
  },
  async sortDatetimeDesc({ limit }) {
    // Top-k over the datetime column, read chunk by chunk with timestamps as numbers
    const top = [];
    await parquetRead({
      ...base(), columns: [ctx.dtColumn], parsers: msParsers,
      onChunk: ({ columnData, rowStart }) => {
        for (let i = 0; i < columnData.length; i++) {
          const v = columnData[i];
          if (v === null || v === undefined) {
            continue;
          }
          if (top.length < limit || v > top[top.length - 1][0]) {
            top.push([v, rowStart + i]);
            top.sort((a, b) => b[0] - a[0]);
            if (top.length > limit) {
              top.pop();
            }
          }
        }
      }
    });
    const items = [];
    for (const [, row] of top) {
      const rows = await parquetReadObjects({ ...base(), columns: lightColumns(), rowStart: row, rowEnd: row + 1 });
      items.push(rowToItem(rows[0]));
    }
    return items;
  }
};

// Derives the scenario parameters from the file itself, without counting the requests
async function prepare({ url, limit }) {
  const c = await open(url, fetch);
  const prev = ctx;
  ctx = c;
  try {
    const first = await parquetReadObjects({ ...base(), columns: lightColumns(), rowStart: 0, rowEnd: 1 });
    const midRow = Math.floor(c.numRows / 2);
    const mid = await parquetReadObjects({ ...base(), columns: ['id'], rowStart: midRow, rowEnd: midRow + 1 });
    const b = first[0].bbox;
    const box = Array.isArray(b) ? [b[0], b[1], b[2], b[3]] : b ? [b.xmin, b.ymin, b.xmax, b.ymax] : null;
    const t = new Date(first[0][c.dtColumn]).getTime();
    const day = 24 * 3600 * 1000;
    return {
      limit,
      midRow,
      midId: mid[0].id,
      bbox: box ? [box[0] - 0.5, box[1] - 0.5, box[2] + 0.5, box[3] + 0.5] : null,
      datetime: [new Date(t - 3 * day).toISOString(), new Date(t + 3 * day).toISOString()]
    };
  } finally {
    ctx = prev;
  }
}

self.onmessage = async ({ data }) => {
  const { id, method, args } = data;
  try {
    let result;
    if (method === 'prepare') {
      result = await prepare(args);
    }
    else {
      counter.requests = 0;
      counter.bytes = 0;
      const t0 = performance.now();
      const value = await scenarios[method](args);
      const ms = performance.now() - t0;
      const items = Array.isArray(value) ? value : null;
      result = { ms, requests: counter.requests, bytes: counter.bytes, count: items ? items.length : undefined, info: items ? undefined : value, sample: items ? items[0] : undefined };
    }
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: String(error?.stack || error) });
  }
};
