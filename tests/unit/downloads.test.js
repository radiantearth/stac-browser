// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import axios from 'axios';
import { createTestStore } from './app.js';

// Downloads through JavaScript (altDownload) with the requests of axios mocked,
// as the fetch adapter of axios can't stream responses in happy-dom

vi.mock('axios', () => ({ default: vi.fn() }));

const saved = vi.hoisted(() => []);
vi.mock('../../src/io/download.js', async importOriginal => ({
  ...(await importOriginal()),
  loadStreamSaver: () => ({
    createWriteStream(filename) {
      saved.push(filename);
      return new WritableStream();
    }
  })
}));

const ROOT_URL = 'https://stac.example/catalog.json';
const HREF = 'https://stac.example/data.nc';
const API_KEY_HEADER = { type: 'apiKey', in: 'header', name: 'X-API-Key' };
const ASSET = { href: HREF, type: 'application/x-netcdf', title: 'NetCDF Data', roles: ['data'] };

const stream = text => new Response(text).body;

// Mocks the requests, errors thrown by the handler reject the request
const respond = handler => axios.mockImplementation(options => Promise.resolve(options).then(handler));

const success = (options, headers = {}) => ({ config: { url: options.url }, data: stream('data'), headers: new Headers(headers) });

function httpError(status, body) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data: stream(JSON.stringify(body)) }
  });
}

async function setup(config = {}) {
  const { store } = createTestStore({ catalogUrl: ROOT_URL, ...config });
  if (config.authConfig) {
    await store.dispatch('auth/updateMethod', config.authConfig);
  }
  return store;
}

// Downloads the asset and logs in with the credentials when asked to
async function download(store, asset, credentials = null) {
  const downloading = store.dispatch('altDownload', asset);
  if (credentials) {
    await vi.waitFor(() => expect(store.getters['auth/showLogin']).toBe(true));
    await store.dispatch('auth/finalizeLogin', credentials);
  }
  await downloading;
}

beforeEach(() => {
  axios.mockReset();
  saved.length = 0;
});

describe('Downloads', () => {
  test('a POST download sends the body and the headers of the asset', async () => {
    respond(options => success(options));
    const store = await setup();
    await download(store, { ...ASSET, method: 'POST', body: { foo: 'bar' }, headers: { 'X-Asset': 'a' } });

    expect(axios).toHaveBeenCalledOnce();
    const options = axios.mock.calls[0][0];
    expect(options).toMatchObject({ method: 'post', url: HREF, data: { foo: 'bar' }, adapter: 'fetch', responseType: 'stream' });
    expect(options.headers['X-Asset']).toBe('a');
    expect(saved).toEqual(['data.nc']);
  });

  test('a download sends only the credentials and the headers of the asset', async () => {
    respond(options => {
      if (options.headers['X-API-Key'] !== 'secret') {
        throw httpError(401, { code: 401, description: 'Unauthorized' });
      }
      return success(options);
    });
    const store = await setup({ authConfig: API_KEY_HEADER });
    await download(store, { ...ASSET, headers: { 'X-Asset': 'a' } }, 'secret');

    expect(axios).toHaveBeenCalledTimes(2);
    // The fetch adapter of axios would add a User-Agent, false removes it
    expect(axios.mock.calls[1][0].headers).toEqual({ 'Accept': '*/*', 'X-API-Key': 'secret', 'X-Asset': 'a', 'User-Agent': false });
  });

  test('a failed download shows the error description of the server', async () => {
    respond(() => {
      throw httpError(400, { code: 400, description: 'Invalid body from server' });
    });
    const store = await setup();
    await download(store, { ...ASSET, method: 'POST', body: { foo: 'bar' } });

    expect(store.state.globalError.message).toBe('Invalid body from server');
    expect(store.state.downloads).toEqual({});
    expect(saved).toEqual([]);
  });

  test('a download retried after a login is tracked under the URL with the credentials', async () => {
    respond(options => {
      if (new URL(options.url).searchParams.get('key') !== 'secret') {
        throw httpError(401, { code: 401, description: 'Unauthorized' });
      }
      return success(options);
    });
    const store = await setup({ authConfig: { type: 'apiKey', in: 'query', name: 'key' } });
    const streamed = [];
    store.subscribe(mutation => {
      if (mutation.type === 'startDownload' && mutation.payload.fileStream) {
        streamed.push(mutation.payload.href);
      }
    });
    await download(store, { ...ASSET, method: 'POST', body: { foo: 'bar' } }, 'secret');

    expect(streamed).toEqual([`${HREF}?key=secret`]);
    expect(store.state.downloads).toEqual({});
  });

  test('a download is saved with the file name of the server', async () => {
    respond(options => success(options, { 'Content-Disposition': 'attachment; filename="result.nc"' }));
    const store = await setup();
    await download(store, { ...ASSET, method: 'POST', body: { foo: 'bar' } });

    expect(saved).toEqual(['result.nc']);
    expect(store.state.globalError).toBeNull();
  });
});
