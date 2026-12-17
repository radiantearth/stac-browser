// Keeps footers and small files across page loads in the Cache API of the browser.
// Entries are only valid for the same size and Last-Modified / ETag of the file.
const CACHE_NAME = 'stac-geoparquet-v1';

export class PersistentCache {

  constructor(maxEntries) {
    this.maxEntries = maxEntries;
    this.cache = null;
    if (maxEntries > 0 && typeof caches !== 'undefined') {
      this.cache = caches.open(CACHE_NAME).catch(() => null);
    }
  }

  static request(type, key) {
    return new Request(`https://stac-geoparquet.invalid/${type}/${encodeURIComponent(key)}`);
  }

  async get(type, key) {
    const cache = await this.cache;
    if (!cache || !key) {
      return null;
    }
    try {
      const res = await cache.match(PersistentCache.request(type, key));
      return res ? await res.arrayBuffer() : null;
    } catch {
      return null;
    }
  }

  async put(type, key, buffer) {
    const cache = await this.cache;
    if (!cache || !key) {
      return;
    }
    try {
      await cache.put(PersistentCache.request(type, key), new Response(buffer));
      // The oldest entries are removed first (keys are in insertion order)
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - this.maxEntries)).map(k => cache.delete(k)));
    } catch {
      // Quota exceeded or storage not available: works without the cache
    }
  }

}
