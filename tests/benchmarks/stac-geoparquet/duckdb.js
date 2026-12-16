import * as duckdb from '@duckdb/duckdb-wasm';
import ehWasm from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import ehWorker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import * as stacWasmBg from 'stac-wasm/stac_wasm_bg.js';
import stacWasmUrl from 'stac-wasm/stac_wasm_bg.wasm?url';
import { rowToItem, wkbToGeoJson } from './convert.js';

let db = null;
let conn = null;
let ctx = null;
let stacWasmReady = null;

const q = s => `'${String(s).replace(/'/g, "''")}'`;
const ident = s => `"${String(s).replace(/"/g, '""')}"`;

function plain(v) {
  if (v === null || v === undefined || v instanceof Date || v instanceof Uint8Array) {
    return v;
  }
  if (typeof v === 'bigint') {
    return v;
  }
  if (ArrayBuffer.isView(v)) {
    return Array.from(v);
  }
  if (typeof v === 'object') {
    if (typeof v.toArray === 'function' && !Array.isArray(v)) {
      return Array.from(v.toArray(), plain);
    }
    if (Array.isArray(v)) {
      return v.map(plain);
    }
    const src = typeof v.toJSON === 'function' ? v.toJSON() : v;
    const out = {};
    for (const [k, val] of Object.entries(src)) {
      out[k] = plain(val);
    }
    return out;
  }
  return v;
}

async function query(sql) {
  return conn.query(sql);
}

async function rows(sql) {
  const table = await query(sql);
  return table.toArray().map(r => plain(r.toJSON()));
}

const toItems = list => list.map(r => rowToItem(r, wkbToGeoJson));

function src() {
  return `read_parquet(${q(ctx.url)})`;
}

function lightColumns() {
  return ['id', 'collection', ctx.dtColumn, 'bbox'].filter(c => c && ctx.columns.includes(c)).map(ident).join(', ');
}

function bboxWhere([minx, miny, maxx, maxy]) {
  if (ctx.bboxKind === 'struct') {
    return `bbox.xmin <= ${maxx} AND bbox.xmax >= ${minx} AND bbox.ymin <= ${maxy} AND bbox.ymax >= ${miny}`;
  }
  return `bbox[1] <= ${maxx} AND bbox[3] >= ${minx} AND bbox[2] <= ${maxy} AND bbox[4] >= ${miny}`;
}

export async function init(options = {}) {
  const worker = new Worker(ehWorker);
  db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(ehWasm);
  if (options.ranges) {
    // Try to force range requests instead of full downloads
    await db.open({ filesystem: { reliableHeadRequests: true, allowFullHTTPReads: false } });
  }
  conn = await db.connect();
  // Loads the parquet extension (fetched at runtime in the wasm build)
  await query('LOAD parquet');
}

async function loadStacWasm() {
  if (!stacWasmReady) {
    stacWasmReady = WebAssembly.instantiateStreaming(fetch(stacWasmUrl), { './stac_wasm_bg.js': stacWasmBg }).then(({ instance }) => {
      stacWasmBg.__wbg_set_wasm(instance.exports);
      instance.exports.__wbindgen_start();
    });
  }
  return stacWasmReady;
}

export const scenarios = {
  async open({ url }) {
    ctx = { url };
    const desc = await rows(`DESCRIBE SELECT * FROM ${src()}`);
    ctx.columns = desc.map(r => r.column_name);
    const bboxType = desc.find(r => r.column_name === 'bbox')?.column_type || '';
    ctx.bboxKind = !bboxType ? 'none' : bboxType.startsWith('STRUCT') ? 'struct' : 'list';
    ctx.dtColumn = ctx.columns.includes('datetime') ? 'datetime' : ctx.columns.includes('start_datetime') ? 'start_datetime' : null;
    const meta = await rows(`SELECT num_rows, num_row_groups FROM parquet_file_metadata(${q(url)})`);
    await rows(`SELECT key, value FROM parquet_kv_metadata(${q(url)})`);
    await rows(`SELECT row_group_id, path_in_schema, stats_min_value, stats_max_value FROM parquet_metadata(${q(url)}) WHERE path_in_schema IN ('datetime', 'start_datetime', 'end_datetime') OR path_in_schema LIKE 'bbox%'`);
    return { rows: Number(meta[0].num_rows), rowGroups: Number(meta[0].num_row_groups), bboxKind: ctx.bboxKind };
  },
  async page1Light({ limit }) {
    return toItems(await rows(`SELECT ${lightColumns()} FROM ${src()} LIMIT ${limit}`));
  },
  async page5Light({ limit }) {
    return toItems(await rows(`SELECT ${lightColumns()} FROM ${src()} LIMIT ${limit} OFFSET ${4 * limit}`));
  },
  async page1LightGeom({ limit }) {
    return toItems(await rows(`SELECT ${lightColumns()}, geometry FROM ${src()} LIMIT ${limit}`));
  },
  async page1Full({ limit }) {
    return toItems(await rows(`SELECT * FROM ${src()} LIMIT ${limit}`));
  },
  async page1FullStacWasm({ limit }) {
    await loadStacWasm();
    const table = await query(`SELECT * FROM ${src()} LIMIT ${limit}`);
    return stacWasmBg.arrowToStacJson(table);
  },
  async itemByRow({ midRow }) {
    const list = await rows(`SELECT * EXCLUDE (file_row_number) FROM read_parquet(${q(ctx.url)}, file_row_number = true) WHERE file_row_number = ${midRow}`);
    return toItems(list);
  },
  async itemById({ midId }) {
    return toItems(await rows(`SELECT * FROM ${src()} WHERE id = ${q(midId)} LIMIT 1`));
  },
  async searchBbox({ limit, bbox }) {
    if (ctx.bboxKind === 'none') {
      throw new Error('No bbox column');
    }
    return toItems(await rows(`SELECT ${lightColumns()} FROM ${src()} WHERE ${bboxWhere(bbox)} LIMIT ${limit}`));
  },
  async searchDatetime({ limit, datetime }) {
    const [start, end] = datetime;
    return toItems(await rows(`SELECT ${lightColumns()} FROM ${src()} WHERE ${ident(ctx.dtColumn)} BETWEEN ${q(start)}::TIMESTAMPTZ AND ${q(end)}::TIMESTAMPTZ LIMIT ${limit}`));
  },
  async searchCloud({ limit }) {
    if (!ctx.columns.includes('eo:cloud_cover')) {
      throw new Error('No eo:cloud_cover column');
    }
    return toItems(await rows(`SELECT ${lightColumns()}, "eo:cloud_cover" FROM ${src()} WHERE "eo:cloud_cover" < 10 LIMIT ${limit}`));
  },
  async sortDatetimeDesc({ limit }) {
    return toItems(await rows(`SELECT ${lightColumns()} FROM ${src()} ORDER BY ${ident(ctx.dtColumn)} DESC NULLS LAST LIMIT ${limit}`));
  }
};
