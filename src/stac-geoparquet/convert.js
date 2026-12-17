import { wkbToGeoJson } from './wkb.js';

// Item fields that are columns of their own, all other columns are properties
export const ITEM_FIELDS = ['type', 'stac_version', 'stac_extensions', 'id', 'geometry', 'bbox', 'links', 'assets', 'collection'];
const ITEM_FIELD_SET = new Set(ITEM_FIELDS);

function isGeometryKey(key) {
  return key === 'geometry' || key.endsWith(':geometry');
}

function decodeGeometry(value) {
  if (value instanceof Uint8Array) {
    try {
      return wkbToGeoJson(value);
    } catch {
      return null;
    }
  }
  return value;
}

/**
 * Converts a value read from Parquet to plain JSON: removes nulls (structs are unified
 * across rows, so missing fields are null), converts BigInts, dates and WKB.
 */
export function toJson(value, key = '') {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? undefined : value.toISOString();
  }
  if (value instanceof Uint8Array) {
    return isGeometryKey(key) ? (decodeGeometry(value) ?? undefined) : undefined;
  }
  if (typeof value === 'string' && isGeometryKey(key)) {
    // WKB that happened to be valid UTF-8 was decoded as text, the decoding is lossless
    return decodeGeometry(new TextEncoder().encode(value)) ?? undefined;
  }
  if (ArrayBuffer.isView(value)) {
    return Array.from(value, v => toJson(v));
  }
  if (Array.isArray(value)) {
    // null is a value in arrays, unlike values that can't be converted
    return value.map(v => (v === null ? null : toJson(v))).filter(v => v !== undefined);
  }
  if (typeof value === 'object') {
    // GeoJSON geometries are kept as they are
    if (isGeometryKey(key) && typeof value.type === 'string') {
      return value;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const converted = toJson(v, k);
      if (converted !== undefined) {
        out[k] = converted;
      }
    }
    return out;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return undefined;
  }
  return value;
}

export function toBbox(bbox) {
  if (Array.isArray(bbox) || ArrayBuffer.isView(bbox)) {
    const b = Array.from(bbox, Number);
    return b.length === 4 || b.length === 6 ? b : undefined;
  }
  if (bbox && typeof bbox === 'object') {
    const b = 'zmin' in bbox && bbox.zmin !== null && bbox.zmin !== undefined
      ? [bbox.xmin, bbox.ymin, bbox.zmin, bbox.xmax, bbox.ymax, bbox.zmax]
      : [bbox.xmin, bbox.ymin, bbox.xmax, bbox.ymax];
    return b.every(v => typeof v === 'number') ? b : undefined;
  }
  return undefined;
}

export function bboxToPolygon(b) {
  const [minx, miny, maxx, maxy] = b.length === 6 ? [b[0], b[1], b[3], b[4]] : b;
  const ring = (x0, x1) => [[x0, miny], [x1, miny], [x1, maxy], [x0, maxy], [x0, miny]];
  if (minx > maxx) {
    // Crosses the antimeridian (RFC 7946, 5.2)
    return { type: 'MultiPolygon', coordinates: [[ring(minx, 180)], [ring(-180, maxx)]] };
  }
  return { type: 'Polygon', coordinates: [ring(minx, maxx)] };
}

// Columns of Collections and Catalogs that duplicate the extent in "content" (stac-geoparquet PR #52)
const COLLECTION_EXTENT_COLUMNS = new Set(['geometry', 'bbox', 'start_datetime', 'end_datetime', 'content']);

function parseJson(value) {
  if (typeof value !== 'string') {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/**
 * Converts a row of a Collections and Catalogs file to a STAC Collection or Catalog:
 * the content column with all other fields, the other columns on top.
 */
export function rowToCollection(row) {
  const content = parseJson(row.content);
  const obj = content && typeof content === 'object' && !Array.isArray(content) ? { ...content } : {};
  for (const [key, value] of Object.entries(row)) {
    if (COLLECTION_EXTENT_COLUMNS.has(key)) {
      continue;
    }
    let converted = toJson(value, key);
    if (key === 'summaries' && converted && typeof converted === 'object') {
      // map<string, JSON>
      converted = Object.fromEntries(Object.entries(converted).map(([k, v]) => [k, parseJson(v)]));
    }
    if (converted !== undefined) {
      obj[key] = converted;
    }
  }
  if (!Array.isArray(obj.links)) {
    obj.links = [];
  }
  return obj;
}

/**
 * Converts a row to a STAC Item. Links are taken as they are, the API rewrites them.
 *
 * @param {object} row
 * @param {boolean} partial - Whether only some columns were read
 */
export function rowToItem(row, partial = false) {
  const properties = {};
  for (const [key, value] of Object.entries(row)) {
    if (ITEM_FIELD_SET.has(key)) {
      continue;
    }
    const converted = toJson(value, key);
    if (converted !== undefined) {
      properties[key] = converted;
    }
  }
  if (!('datetime' in properties)) {
    // Required by STAC, null if start and end are given
    properties.datetime = null;
  }
  const bbox = toBbox(row.bbox);
  let geometry = toJson(row.geometry, 'geometry') ?? null;
  if (!geometry && partial && bbox) {
    // Partial items in lists may come without geometry, the full item has it
    geometry = bboxToPolygon(bbox);
  }
  const item = {
    type: 'Feature',
    stac_version: typeof row.stac_version === 'string' ? row.stac_version : '1.1.0',
    stac_extensions: Array.isArray(row.stac_extensions) ? row.stac_extensions : [],
    id: String(row.id),
    geometry,
    properties,
    links: toJson(row.links) ?? [],
    assets: toJson(row.assets) ?? {}
  };
  if (bbox && geometry) {
    item.bbox = bbox;
  }
  if (typeof row.collection === 'string') {
    item.collection = row.collection;
  }
  return item;
}
