import { getErrorMessage } from '../store/utils.js';
import { TextStreamReader } from './stream.js';
import { parseMediaType } from '../mediatypes.js';

export function isAbortError(error) {
  return error?.name === 'AbortError' || error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED';
}

function toNumber(value) {
  const number = Number.parseInt(value, 10);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

// Other origins hide Content-Encoding unless it's exposed, so Content-Length may be the compressed size
function isSameOrigin(url) {
  try {
    return new URL(url, globalThis.location?.href).origin === globalThis.location?.origin;
  } catch {
    return false;
  }
}

function getHeader(response, name) {
  const headers = response?.headers;
  if (!headers) {
    return null;
  }
  return (typeof headers.get === 'function' ? headers.get(name) : headers[name]) ?? null;
}

/**
 * Converts request errors to errors with a message for users.
 * Error responses are streamed, so the body is read for the message of the server.
 */
export async function toUserError(error) {
  const response = error?.response;
  if (response?.data instanceof ReadableStream) {
    const text = await new Response(response.data).text().catch(() => '');
    let data = text.length > 500 ? '' : text;
    try {
      data = JSON.parse(text);
    } catch {
      // Not JSON, use the text
    }
    response.data = data;
  }
  return error?.isAxiosError ? new Error(getErrorMessage(error)) : error;
}

/**
 * Requests a file through the request handling of STAC Browser, which adds credentials etc.
 */
export class FileSource {

  constructor(store, data) {
    this.store = store;
    this.data = data;
    this.url = data.getAbsoluteUrl ? data.getAbsoluteUrl() : data.href;
    const size = data['file:size'];
    this.size = Number.isSafeInteger(size) && size > 0 ? size : null;
    this.contentType = null;
  }

  link(headers = {}, method = 'GET') {
    return {
      href: this.url,
      method,
      headers: Object.assign({}, this.data.headers, headers)
    };
  }

  async request({ signal = null } = {}) {
    const axiosOptions = { adapter: 'fetch', responseType: 'stream', signal };
    const response = await this.store.dispatch('request', { link: this.link(), download: true, axiosOptions });
    const contentType = getHeader(response, 'content-type');
    if (contentType) {
      this.contentType = contentType;
    }
    if (this.size === null && response.status === 200 && !getHeader(response, 'content-encoding') && isSameOrigin(this.url)) {
      this.size = toNumber(getHeader(response, 'content-length'));
    }
    return response;
  }

  getCharset() {
    return parseMediaType(this.contentType)?.parameters.charset ?? parseMediaType(this.data.type)?.parameters.charset ?? null;
  }

  /**
   * Returns the stream of the whole file.
   */
  async stream(signal) {
    const response = await this.request({ signal });
    return response.data;
  }

}

/**
 * Reads the beginning of a file as text, at most `maxBytes`, with a single request.
 * Readers can override `transform()` to format the text, e.g. indent it.
 */
export class TextFileReader {

  constructor(source, { maxBytes }) {
    this.source = source;
    this.maxBytes = maxBytes;
    this.reader = null;
  }

  async open({ signal }) {
    this.reader = new TextStreamReader(await this.source.stream(signal), {
      maxBytes: this.maxBytes,
      charset: this.source.getCharset(),
      getTotal: () => this.source.size
    });
    const text = await this.reader.read(this.maxBytes);
    const { bytes, truncated } = this.reader;
    this.reader.close();
    return this.transform({ text, bytes, truncated });
  }

  transform(content) {
    return content;
  }

  close() {
    this.reader?.close();
  }

}
