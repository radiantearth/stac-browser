// Virtual URLs: <source>/~/<STAC API path>, e.g. https://example.com/items.parquet/~/collections/a/items/b
// The source is a stac-geoparquet file or a STAC Collection with parquet assets.
// Kept free of dependencies, it's part of the main bundle.

export const MARKER = '~';

// Response header of item lists that contain partial items
export const PARTIAL_HEADER = 'x-stac-geoparquet-partial';

const MARKER_SEGMENT = /^(~|%7e)$/i;
const PARQUET_FILE = /\.(geo)?parquet$/i;

function parse(url) {
  if (typeof url !== 'string') {
    url = String(url);
  }
  const match = url.match(/^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)([^?#]*)(\?[^#]*)?/i);
  if (!match) {
    return null;
  }
  return { origin: match[1], path: match[2] || '/', query: match[3] || '' };
}

/**
 * Splits a virtual URL into the source URL and the API path.
 *
 * @param {string} url
 * @returns {{source: string, path: string, query: string} | null}
 */
export function splitVirtualUrl(url) {
  const parts = parse(url);
  if (!parts) {
    return null;
  }
  const segments = parts.path.split('/');
  const index = segments.findIndex(s => MARKER_SEGMENT.test(s));
  if (index < 1) {
    return null;
  }
  const source = parts.origin + segments.slice(0, index).join('/');
  const path = '/' + segments.slice(index + 1).join('/');
  return { source, path, query: parts.query };
}

export function isVirtualUrl(url) {
  return splitVirtualUrl(url) !== null;
}

/**
 * Returns the URL of the virtual API for a source, optionally for an API path.
 */
export function toVirtualUrl(source, path = '/') {
  return source.replace(/\/+$/, '') + '/' + MARKER + (path.startsWith('/') ? path : '/' + path);
}

/**
 * Whether the URL points to a parquet file directly (by file extension), not to a virtual API.
 * URLs with a query string are excluded, virtual URLs can't contain one for the source.
 */
export function isParquetFileUrl(url) {
  const parts = parse(url);
  return Boolean(parts) && !parts.query && !isVirtualUrl(url) && PARQUET_FILE.test(parts.path);
}
