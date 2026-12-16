// Runs the emulated STAC API in a Web Worker, so that reading and decoding never block the page.
import { StacGeoParquetApi } from './api.js';
import { Channel } from './rpc.js';

const channel = new Channel(self);
const PREPARED_TTL = 5 * 60 * 1000;
const prepared = new Map();
let api = null;

// Asks the page for the URL and headers to use (authentication, query parameters), cached for a while
function prepare(url) {
  const cached = prepared.get(url);
  if (cached && cached.expires > Date.now()) {
    return cached.promise;
  }
  const promise = channel.call('prepareRequest', [url]).catch(() => ({ url, headers: {} }));
  prepared.set(url, { promise, expires: Date.now() + PREPARED_TTL });
  return promise;
}

async function dataFetch(url, init = {}) {
  const p = await prepare(url);
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(p.headers || {})) {
    headers.set(key, value);
  }
  return fetch(p.url || url, { ...init, headers });
}

// Texts for users are translated by the page, which has the messages
function translate(key, params, plural) {
  return channel.call('translate', [key, params, plural]);
}

channel.handle('init', options => {
  api = new StacGeoParquetApi({ fetch: dataFetch, translate, options });
  return true;
});

channel.handle('request', (request, signal) => api.handle(request, signal));

channel.handle('describe', source => api.describe(source));
