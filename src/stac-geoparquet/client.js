// Page side: starts the worker on first use and provides an axios adapter for virtual URLs.
import { AxiosError, AxiosHeaders } from 'axios';
import { Channel } from './rpc.js';

const TRACE_KEY = 'stacGeoParquetTrace';
const TRACE_BUFFER = 200;

let channel = null;
let ready = null;
let prepareRequest = (url) => ({ url, headers: {} });
let translate = () => null;

function tracingEnabled() {
  try {
    return globalThis.localStorage?.getItem(TRACE_KEY) === '1';
  } catch {
    return false;
  }
}

function recordTrace(trace) {
  if (!trace || !tracingEnabled()) {
    return;
  }
  const buffer = globalThis.__stacGeoParquetTraces || (globalThis.__stacGeoParquetTraces = []);
  buffer.push(trace);
  if (buffer.length > TRACE_BUFFER) {
    buffer.shift();
  }
  console.debug('[stac-geoparquet]', `${trace.method} ${trace.url}`, `${Math.round(trace.ms)} ms`, trace.counters, trace.phases);
}

/**
 * Starts the worker if needed.
 *
 * @param {object} config
 * @param {function(string): {url: string, headers: object}} config.prepareRequest - Returns the URL and headers for a data request
 * @param {function(string, object, number=): string} [config.translate] - Translates the texts of the API for users
 * @param {object} [config.options] - Options of the API, see DEFAULT_OPTIONS in api.js
 */
export function connect({ prepareRequest: prepare, translate: translateFn, options = {} }) {
  if (typeof prepare === 'function') {
    prepareRequest = prepare;
  }
  if (typeof translateFn === 'function') {
    translate = translateFn;
  }
  if (!ready) {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'stac-geoparquet' });
    const current = new Channel(worker);
    channel = current;
    // If the worker can't be loaded or fails, pending calls fail and the next request starts a new worker
    worker.addEventListener('error', event => {
      event.preventDefault?.();
      worker.terminate();
      current.rejectAll(new Error(`The stac-geoparquet worker failed: ${event.message || 'unknown error'}`));
      if (channel === current) {
        channel = null;
        ready = null;
      }
    });
    channel.handle('prepareRequest', url => prepareRequest(url));
    channel.handle('translate', (key, params, plural) => translate(key, params, plural));
    ready = channel.call('init', [options]);
  }
  return ready;
}

/**
 * Sends a request to the emulated API.
 *
 * @param {{method?: string, url: string, body?: any}} request
 * @param {AbortSignal} [signal]
 */
export async function request(req, signal = null) {
  await ready;
  const res = await channel.call('request', [req], signal);
  recordTrace(res.trace);
  return res;
}

/**
 * Describes the files of a source for users, see StacGeoParquetApi.describe.
 *
 * @param {string} source
 */
export async function describe(source) {
  await ready;
  return channel.call('describe', [source]);
}

/**
 * An axios adapter that answers requests for virtual URLs with the emulated API.
 * Errors are AxiosErrors with a response, like for any other API.
 */
export function axiosAdapter(config) {
  return async (axiosConfig) => {
    connect(config);
    let body = axiosConfig.data;
    if (typeof body === 'string' && body.length > 0) {
      try {
        body = JSON.parse(body);
      } catch {
        // Keep it as it is, the API reports invalid bodies
      }
    }
    const res = await request({ method: axiosConfig.method, url: axiosConfig.url, body }, axiosConfig.signal);
    const response = {
      data: res.data,
      status: res.status,
      statusText: String(res.status),
      headers: new AxiosHeaders(res.headers),
      config: axiosConfig,
      request: null
    };
    const validate = axiosConfig.validateStatus;
    if (!validate || validate(res.status)) {
      return response;
    }
    throw new AxiosError(
      `Request failed with status code ${res.status}`,
      res.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      axiosConfig,
      null,
      response
    );
  };
}
