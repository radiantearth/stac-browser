// Runs the emulated STAC API in a Web Worker, so that reading and decoding never block the page.
import { StacGeoParquetApi } from './api.js';
import { Channel } from './rpc.js';

const channel = new Channel(self);
let api = null;

// Asks the page for the URL and headers to use (authentication, query parameters), for each request,
// so that changed credentials (login, logout, refreshed tokens) are used right away
function prepare(url) {
  return channel.call('prepareRequest', [url]).catch(() => ({ url, headers: {} }));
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
  api = new StacGeoParquetApi({ fetch: dataFetch, prepare, translate, options });
  return true;
});

channel.handle('request', (request, signal) => api.handle(request, signal));

channel.handle('describe', source => api.describe(source));
