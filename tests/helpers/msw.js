/**
* MSW handler helpers shared by the e2e tests (playwright-msw worker) and the
* unit tests (msw/node server). Both accept any object with `use()`.
*/

import { http, HttpResponse } from 'msw';

/**
* Register a mock STAC resource response via MSW.
* Mocks a successful JSON response with the provided data.
* Used for homepage.spec.js tests to mock the STAC Index.
* 
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {string} url – exact URL to intercept
* @param {object} mockData – the JSON data to return in the response
* @param {object} [options] – additional options for the mock response
* @param {number} [options.status=200] – HTTP status code for the response
* @param {number} [options.delay=0] – artificial delay in milliseconds before responding
*/
export async function mockStacResource(worker, url, mockData, options = {}) {
  const status = options.status ?? 200;
  const delay = options.delay ?? 0;
  await worker.use(
    http.all(url, async () => {
      if (delay > 0) {
        await new Promise(resolve => {
          setTimeout(resolve, delay);
        });
      }
      return HttpResponse.json(mockData, { status });
    }),
  );
}

/**
* Register an error response for a URL via MSW.
*
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {string} url – exact URL to intercept
* @param {number} [status=404]
* @param {string} [message='Not Found']
*/
export async function mockStacError(worker, url, status = 404, message = 'Not Found') {
  await worker.use(
    http.all(url, () => {
      return HttpResponse.json(
        { code: status, description: message },
        { status },
      );
    }),
  );
}

/**
* Mock an OPTIONS preflight response that advertises the allowed HTTP methods
* via the `Allow` header (comma-separated, as real servers send it).
*
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {string} url – exact URL to intercept
* @param {string[]} [methods=[]] – allowed methods, e.g. ['GET', 'PUT', 'DELETE']
*/
export async function mockOptions(worker, url, methods = []) {
  await worker.use(
    http.options(url, () =>
      // Use 200 with a (empty) body rather than 204: MSW's service worker drops
      // response headers on a null-body 204, which would hide the Allow header.
      // `Allow` is not a CORS-safelisted response header, so a cross-origin server
      // must also expose it explicitly for the browser to let JS read it.
      HttpResponse.json({}, {
        status: 200,
        headers: {
          Allow: methods.join(', '),
          'Access-Control-Expose-Headers': 'Allow'
        }
      })
    )
  );
}

/**
* Mock a transactional write (PUT/POST/DELETE) response for a URL.
*
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {'put'|'post'|'delete'} method
* @param {string} url – exact URL to intercept
* @param {object} [options]
* @param {number} [options.status] – response status (defaults per method)
* @param {string} [options.location] – Location header (for POST create)
* @param {object|null} [options.body] – JSON body to return (null → empty body)
*/
export async function mockTransaction(worker, method, url, options = {}) {
  let status = options.status;
  if (status === undefined) {
    if (method === 'post') {
      status = 201;
    } else if (method === 'delete') {
      status = 204;
    } else {
      status = 200;
    }
  }
  const headers = {};
  if (options.location) {
    headers.Location = options.location;
  }
  await worker.use(
    http[method](url, () => {
      if (options.body === null || status === 204) {
        return new HttpResponse(null, { status, headers });
      }
      return HttpResponse.json(options.body ?? {}, { status, headers });
    })
  );
}

/**
* Guard a mocked URL with an authentication check.
*
* Registers an MSW handler that returns 401 unless `check(request)` passes.
* When the check passes, the handler yields (returns undefined) so the regular
* resource handler (e.g. registered by `instance.createServer`) builds the
* response. Register this AFTER `createServer` — for the same path, handlers
* registered later take precedence in playwright-msw.
*
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {string} url – exact URL to guard
* @param {(request: Request) => boolean} check – returns true when the request is authenticated
*/
export async function requireAuth(worker, url, check) {
  await worker.use(
    http.get(url, ({ request }) => {
      if (check(request)) {
        return undefined; // fall through to the resource handler
      }
      return HttpResponse.json(
        { code: 401, description: 'Unauthorized' },
        { status: 401 },
      );
    }),
  );
}

/**
* Record the headers of every request to a URL without affecting the response.
*
* Registers a pass-through MSW handler that stores each request's headers and
* yields to the regular resource handler. Register AFTER `createServer` so it
* runs first (later handlers take precedence in playwright-msw).
*
* Prefer this over `page.waitForRequest` when the request may fire at an
* unpredictable time (e.g. the background prefetch of catalog cards): the
* handler sees every request from the start, so there is no race between the
* request and the registration of a waiter.
*
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {string} url – exact URL to observe
* @returns {Promise<Array<Record<string, string>>>} live array with one header record (lowercase names) per request
*/
export async function recordRequestHeaders(worker, url) {
  const requests = [];
  await worker.use(
    http.get(url, ({ request }) => {
      requests.push(Object.fromEntries([...request.headers].map(([name, value]) => [name.toLowerCase(), value])));
      return undefined; // fall through to the resource handler
    }),
  );
  return requests;
}

/**
* Serve a 1x1 PNG for a URL, optionally guarded by an authentication check,
* and record all requests to it.
*
* Returns the list of recorded requests (`{url, headers}`), which is filled
* as requests arrive — use `expect.poll` to await it.
*
* @param {import('playwright-msw').MockServiceWorker|import('msw/node').SetupServerApi} worker
* @param {string} url – exact URL to serve the image for
* @param {(request: Request) => boolean} [check] – when given, requests failing the check get a 401
* @returns {Promise<Array<{url: string, headers: Object}>>} the recorded requests
*/
export async function mockImage(worker, url, check = null) {
  // A 1x1 transparent PNG
  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
    c => c.charCodeAt(0),
  );
  const requests = [];
  await worker.use(
    http.get(url, ({ request }) => {
      requests.push({
        url: request.url,
        headers: Object.fromEntries(request.headers.entries()),
      });
      if (check && !check(request)) {
        return new HttpResponse(null, { status: 401 });
      }
      return HttpResponse.arrayBuffer(png.buffer.slice(0), {
        headers: { 'Content-Type': 'image/png' },
      });
    }),
  );
  return requests;
}

/** Check that a request carries the given header value. */
export const hasHeader = (name, value) => (request) => request.headers.get(name) === value;

/** Check that a request carries the given query parameter value. */
export const hasQuery = (name, value) => (request) => new URL(request.url).searchParams.get(name) === value;

/** Check that a request carries HTTP Basic credentials for user:password. */
export const hasBasicAuth = (user, password) => (request) =>
  request.headers.get('authorization') === `Basic ${btoa(`${user}:${password}`)}`;
