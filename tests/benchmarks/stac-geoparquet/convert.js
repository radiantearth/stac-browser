// Minimal stac-geoparquet row -> STAC Item conversion for the benchmarks.
// The real conversion lives in src/stac-geoparquet/, this only needs to cost about the same.

const TOP_LEVEL = new Set(['type', 'stac_version', 'stac_extensions', 'id', 'geometry', 'bbox', 'links', 'assets', 'collection']);

export function toIso(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'bigint') {
    // Arrow returns microseconds as bigint
    return new Date(Number(value / 1000n)).toISOString();
  }
  if (typeof value === 'number') {
    return new Date(value).toISOString();
  }
  return value;
}

export function stripNulls(value) {
  if (Array.isArray(value)) {
    return value.map(stripNulls);
  }
  if (value && typeof value === 'object' && !(value instanceof Date) && !ArrayBuffer.isView(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== null && v !== undefined) {
        out[k] = stripNulls(v);
      }
    }
    return out;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return value;
}

function toBbox(bbox) {
  if (Array.isArray(bbox)) {
    return bbox;
  }
  if (bbox && typeof bbox === 'object') {
    return 'zmin' in bbox
      ? [bbox.xmin, bbox.ymin, bbox.zmin, bbox.xmax, bbox.ymax, bbox.zmax]
      : [bbox.xmin, bbox.ymin, bbox.xmax, bbox.ymax];
  }
  return undefined;
}

export function rowToItem(row, decodeGeometry = g => g) {
  const properties = {};
  for (const [key, value] of Object.entries(row)) {
    if (TOP_LEVEL.has(key) || value === null || value === undefined) {
      continue;
    }
    properties[key] = key.endsWith('datetime') || value instanceof Date ? toIso(value) : stripNulls(value);
  }
  const item = {
    type: 'Feature',
    stac_version: row.stac_version || '1.1.0',
    stac_extensions: row.stac_extensions || [],
    id: row.id,
    geometry: row.geometry ? decodeGeometry(row.geometry) : null,
    bbox: toBbox(row.bbox),
    properties,
    links: row.links ? stripNulls(row.links) : [],
    assets: row.assets ? stripNulls(row.assets) : {}
  };
  if (row.collection) {
    item.collection = row.collection;
  }
  return item;
}

// WKB -> GeoJSON for libraries that return raw WKB (DuckDB without the spatial extension)
export function wkbToGeoJson(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  function readGeometry() {
    const le = view.getUint8(offset) === 1;
    offset += 1;
    const rawType = view.getUint32(offset, le);
    offset += 4;
    const type = rawType % 1000;
    const dims = rawType >= 3000 ? 4 : rawType >= 1000 ? 3 : 2;
    const point = () => {
      const p = [];
      for (let i = 0; i < dims; i++) {
        p.push(view.getFloat64(offset, le));
        offset += 8;
      }
      return dims === 4 ? p.slice(0, 3) : p;
    };
    const count = () => {
      const n = view.getUint32(offset, le);
      offset += 4;
      return n;
    };
    const points = () => Array.from({ length: count() }, point);
    const rings = () => Array.from({ length: count() }, points);
    switch (type) {
      case 1: return { type: 'Point', coordinates: point() };
      case 2: return { type: 'LineString', coordinates: points() };
      case 3: return { type: 'Polygon', coordinates: rings() };
      case 4: return { type: 'MultiPoint', coordinates: Array.from({ length: count() }, () => readGeometry().coordinates) };
      case 5: return { type: 'MultiLineString', coordinates: Array.from({ length: count() }, () => readGeometry().coordinates) };
      case 6: return { type: 'MultiPolygon', coordinates: Array.from({ length: count() }, () => readGeometry().coordinates) };
      case 7: return { type: 'GeometryCollection', geometries: Array.from({ length: count() }, readGeometry) };
      default: throw new Error(`Unsupported WKB type ${rawType}`);
    }
  }
  return readGeometry();
}
