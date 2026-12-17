// Recognizes stac-geoparquet assets of Collections. Free of dependencies, it's part of the main bundle.
import { toVirtualUrl } from './url.js';

export const PARQUET_MEDIA_TYPES = ['application/vnd.apache.parquet', 'application/x-parquet'];
// Role of the stac-geoparquet spec for the items of a Collection
export const ITEMS_ROLE = 'collection-mirror';

function resolve(href, base) {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

/**
 * Whether an asset is a stac-geoparquet file with the items of a Collection.
 */
export function isItemParquetAsset(asset) {
  return Boolean(asset) && PARQUET_MEDIA_TYPES.includes(asset.type) && Array.isArray(asset.roles) && asset.roles.includes(ITEMS_ROLE);
}

/**
 * Returns the URLs of the parquet assets of a Collection that contain its items.
 */
export function getItemParquetAssets(collection, baseUrl) {
  if (!collection || typeof collection.assets !== 'object' || collection.assets === null) {
    return [];
  }
  return Object.values(collection.assets)
    .filter(isItemParquetAsset)
    .map(a => resolve(a.href, baseUrl))
    .filter(href => href && /^https?:/i.test(href));
}

/**
 * Returns the links to the queryables and sortables of the items of a Collection in the emulated API.
 */
export function getVirtualSchemaLinks(collection, url) {
  const path = `/collections/${encodeURIComponent(collection.id)}`;
  return [
    { rel: 'http://www.opengis.net/def/rel/ogc/1.0/queryables', href: toVirtualUrl(url, `${path}/queryables`), type: 'application/schema+json' },
    { rel: 'http://www.opengis.net/def/rel/ogc/1.0/sortables', href: toVirtualUrl(url, `${path}/sortables`), type: 'application/schema+json' }
  ];
}

/**
 * Returns a link to the items of a Collection in the emulated API, if the items are only available in stac-geoparquet.
 */
export function getVirtualItemsLink(collection, url, title = null) {
  if (getItemParquetAssets(collection, url).length === 0) {
    return null;
  }
  return {
    rel: 'items',
    href: toVirtualUrl(url, `/collections/${encodeURIComponent(collection.id)}/items`),
    type: 'application/geo+json',
    ...(title ? { title } : {})
  };
}
