/**
 * Synthetic stac-geoparquet file for the tests, written with hyparquet-writer.
 *
 * 30 items in 3 row groups. item-0 crosses the antimeridian, the others are 2° squares
 * along the equator (item-i at longitude -150 + i * 10). item-i is from 2024-01-01 + i days
 * and has i % cloud cover.
 */
import { gzipSync } from 'node:zlib';
import { http, HttpResponse } from 'msw';
import { parquetWriteBuffer } from 'hyparquet-writer';

export const FILE_URL = 'https://stac.example/data/items.parquet';
export const COLLECTION_ID = 'geoparquet-test';
export const ITEM_COUNT = 30;

function wkb(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const parts = [];
  const header = (type) => {
    const b = new DataView(new ArrayBuffer(5));
    b.setUint8(0, 1);
    b.setUint32(1, type, true);
    return new Uint8Array(b.buffer);
  };
  const uint = (n) => {
    const b = new DataView(new ArrayBuffer(4));
    b.setUint32(0, n, true);
    return new Uint8Array(b.buffer);
  };
  const polygon = (rings) => {
    parts.push(header(3), uint(rings.length));
    for (const ring of rings) {
      parts.push(uint(ring.length));
      const b = new DataView(new ArrayBuffer(ring.length * 16));
      ring.forEach(([x, y], i) => {
        b.setFloat64(i * 16, x, true);
        b.setFloat64(i * 16 + 8, y, true);
      });
      parts.push(new Uint8Array(b.buffer));
    }
  };
  if (geometry.type === 'MultiPolygon') {
    parts.push(header(6), uint(polygons.length));
  }
  polygons.forEach(polygon);
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

const square = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];

export function createItems() {
  return Array.from({ length: ITEM_COUNT }, (_, i) => {
    let geometry;
    let bbox;
    if (i === 0) {
      geometry = { type: 'MultiPolygon', coordinates: [square(179, -5, 180, 5), square(-180, -5, -179, 5)] };
      bbox = { xmin: 179, ymin: -5, xmax: -179, ymax: 5 };
    }
    else {
      const x = -150 + i * 10;
      geometry = { type: 'Polygon', coordinates: square(x, -1, x + 2, 1) };
      bbox = { xmin: x, ymin: -1, xmax: x + 2, ymax: 1 };
    }
    return {
      id: `item-${i}`,
      geometry,
      bbox,
      datetime: new Date(Date.UTC(2024, 0, 1 + i)),
      cloudCover: i,
      platform: i % 2 === 0 ? 'even' : 'odd'
    };
  });
}

export function createStacGeoParquet(items = createItems()) {
  const geo = {
    version: '1.1.0',
    primary_column: 'geometry',
    columns: {
      geometry: {
        encoding: 'WKB',
        geometry_types: ['Polygon', 'MultiPolygon'],
        covering: { bbox: { xmin: ['bbox', 'xmin'], ymin: ['bbox', 'ymin'], xmax: ['bbox', 'xmax'], ymax: ['bbox', 'ymax'] } }
      }
    }
  };
  const buffer = parquetWriteBuffer({
    columnData: [
      { name: 'type', data: items.map(() => 'Feature'), type: 'STRING' },
      { name: 'stac_version', data: items.map(() => '1.1.0'), type: 'STRING' },
      { name: 'stac_extensions', data: items.map(() => ['https://stac-extensions.github.io/eo/v2.0.0/schema.json']) },
      { name: 'id', data: items.map(i => i.id), type: 'STRING' },
      { name: 'geometry', data: items.map(i => wkb(i.geometry)), type: 'BYTE_ARRAY' },
      { name: 'bbox', data: items.map(i => i.bbox) },
      { name: 'links', data: items.map(i => [{ rel: 'self', href: `https://stac.example/items/${i.id}.json`, type: 'application/geo+json' }]) },
      { name: 'assets', data: items.map(i => ({ data: { href: `https://stac.example/data/${i.id}.tif`, type: 'image/tiff; application=geotiff', roles: ['data'] } })) },
      { name: 'collection', data: items.map(() => COLLECTION_ID), type: 'STRING' },
      { name: 'datetime', data: items.map(i => i.datetime), type: 'TIMESTAMP' },
      { name: 'eo:cloud_cover', data: items.map(i => i.cloudCover), type: 'DOUBLE' },
      { name: 'platform', data: items.map(i => i.platform), type: 'STRING' }
    ],
    rowGroupSize: 10,
    kvMetadata: [
      { key: 'geo', value: JSON.stringify(geo) },
      { key: 'stac-geoparquet', value: JSON.stringify({ version: '1.1.0' }) }
    ]
  });
  return new Uint8Array(buffer);
}

export const COLLECTIONS_FILE_URL = 'https://stac.example/data/collections.parquet';

/**
 * A file with Collections and Catalogs as proposed in https://github.com/radiantearth/stac-geoparquet-spec/pull/52:
 * the Collection of the items file (with a collection-mirror asset), another Collection and a Catalog.
 */
export function createCollectionsParquet() {
  const extent = (bbox, start, end) => ({ spatial: { bbox: [bbox] }, temporal: { interval: [[start, end]] } });
  const rows = [
    {
      type: 'Collection', id: COLLECTION_ID, title: 'Items in stac-geoparquet', description: 'Items from the stac-geoparquet test file',
      keywords: ['equator'], license: 'CC0-1.0', bbox: { xmin: -180, ymin: -5, xmax: 180, ymax: 5 },
      start: '2024-01-01T00:00:00Z', end: '2024-01-30T00:00:00Z',
      assets: { items: { href: FILE_URL, type: 'application/vnd.apache.parquet', roles: ['collection-mirror'] } },
      links: [{ rel: 'self', href: 'https://stac.example/collections/geoparquet-test.json', type: 'application/json' }]
    },
    {
      type: 'Collection', id: 'other', title: 'Another collection', description: 'Somewhere in the north',
      keywords: ['north'], license: 'CC-BY-4.0', bbox: { xmin: 10, ymin: 50, xmax: 20, ymax: 60 },
      start: '2020-01-01T00:00:00Z', end: '2020-12-31T00:00:00Z',
      assets: null,
      links: [{ rel: 'license', href: 'https://creativecommons.org/licenses/by/4.0/', type: 'text/html' }]
    },
    {
      type: 'Catalog', id: 'catalog', title: 'A catalog', description: 'A catalog with its own location',
      keywords: [], license: null, bbox: null, start: null, end: null, assets: null,
      links: [{ rel: 'self', href: 'https://stac.example/catalog.json', type: 'application/json' }]
    }
  ];
  const buffer = parquetWriteBuffer({
    columnData: [
      { name: 'type', data: rows.map(r => r.type), type: 'STRING' },
      { name: 'stac_version', data: rows.map(() => '1.1.0'), type: 'STRING' },
      { name: 'id', data: rows.map(r => r.id), type: 'STRING' },
      { name: 'title', data: rows.map(r => r.title), type: 'STRING' },
      { name: 'description', data: rows.map(r => r.description), type: 'STRING' },
      { name: 'keywords', data: rows.map(r => r.keywords) },
      { name: 'license', data: rows.map(r => r.license), type: 'STRING' },
      { name: 'links', data: rows.map(r => r.links) },
      { name: 'bbox', data: rows.map(r => r.bbox) },
      { name: 'start_datetime', data: rows.map(r => (r.start ? new Date(r.start) : null)), type: 'TIMESTAMP' },
      { name: 'end_datetime', data: rows.map(r => (r.end ? new Date(r.end) : null)), type: 'TIMESTAMP' },
      { name: 'assets', data: rows.map(r => r.assets) },
      {
        name: 'content',
        data: rows.map(r => (r.type === 'Collection' ? { extent: extent([r.bbox.xmin, r.bbox.ymin, r.bbox.xmax, r.bbox.ymax], r.start, r.end) } : {})),
        type: 'JSON'
      }
    ],
    kvMetadata: [{ key: 'stac-geoparquet', value: JSON.stringify({ version: '1.1.0' }) }]
  });
  return new Uint8Array(buffer);
}

/**
 * MSW handlers that serve the file with range requests.
 * With `compressed`, they behave like servers that compress the file for the transfer without exposing it
 * (e.g. GitHub Pages): the size and the ranges refer to the compressed data, only complete responses are usable.
 */
export function parquetHandlers(url = FILE_URL, bytes = createStacGeoParquet(), { compressed = false } = {}) {
  const headers = {
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range',
    'Content-Type': 'application/vnd.apache.parquet'
  };
  const ranged = compressed ? new Uint8Array(gzipSync(bytes)) : bytes;
  return [
    http.head(url, () => new HttpResponse(null, { status: 200, headers: { ...headers, 'Content-Length': String(ranged.length) } })),
    http.get(url, ({ request }) => {
      const range = request.headers.get('Range')?.match(/^bytes=(\d+)-(\d*)$/);
      if (!range) {
        return new HttpResponse(bytes, { status: 200, headers: { ...headers, 'Content-Length': String(bytes.length) } });
      }
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), ranged.length - 1) : ranged.length - 1;
      const part = ranged.slice(start, end + 1);
      return new HttpResponse(part, {
        status: 206,
        headers: { ...headers, 'Content-Length': String(part.length), 'Content-Range': `bytes ${start}-${end}/${ranged.length}` }
      });
    })
  ];
}
