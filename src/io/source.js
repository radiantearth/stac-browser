import { getErrorMessage } from '../store/utils.js';
import { getBomCharset, gunzipIfCompressed, peekStream, TextStreamReader } from './stream.js';
import { parseMediaType } from '../mediatypes.js';

export class RangeNotSupportedError extends Error {

  // The body may be the whole file, so it's cancelled instead of being kept for the error message
  constructor(response) {
    super('The server does not support range requests');
    this.name = 'RangeNotSupportedError';
    response?.data?.cancel?.().catch(() => {});
  }

}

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

// Reads the expected number of bytes, the stream is cancelled only if it has more data
async function readExactly(stream, length) {
  const bytes = new Uint8Array(length);
  const reader = stream.getReader();
  let pos = 0;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    if (pos + value.length > length) {
      bytes.set(value.subarray(0, length - pos), pos);
      pos = length;
      reader.cancel().catch(() => {});
      break;
    }
    bytes.set(value, pos);
    pos += value.length;
  }
  return pos === length ? bytes : bytes.subarray(0, pos);
}

// gzip-compressed files are detected by their first bytes, not by the media type
async function decompress(result, gunzip) {
  if (!gunzip) {
    return { ...result, gzip: false };
  }
  const { stream, gzip } = await gunzipIfCompressed(result.stream);
  return { ...result, stream, gzip };
}

/**
 * Converts request errors to errors with a message for users.
 * Error responses are streamed, so the body is read for the message of the server.
 */
export async function toUserError(error) {
  const response = error?.response;
  if (response?.data instanceof ReadableStream) {
    const text = await new Response(response.data).text().catch(() => '');
    try {
      response.data = JSON.parse(text);
    } catch {
      response.data = text;
    }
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
    this.size = Number.isSafeInteger(size) && size >= 0 ? size : null;
    this.contentType = null;
  }

  link(headers = {}, method = 'GET') {
    return {
      href: this.url,
      method,
      headers: Object.assign({}, this.data.headers, headers)
    };
  }

  async request({ range = null, signal = null, method = 'GET' } = {}) {
    const axiosOptions = { adapter: 'fetch', responseType: method === 'HEAD' ? 'text' : 'stream', signal };
    const link = this.link(range ? { Range: `bytes=${range}` } : {}, method);
    let response;
    try {
      // The size is optional, so failing HEAD requests don't ask the user to log in
      response = await this.store.dispatch('request', { link, ref: this.data, download: true, axiosOptions, noRetry: method === 'HEAD' });
    } catch (error) {
      if (!range || error?.response || isAbortError(error) || signal?.aborted) {
        throw error;
      }
      // Some range requests need a CORS preflight, which servers may reject: the file is requested as a whole,
      // which callers handle like servers without support for ranges
      const headers = Object.assign({}, link.headers);
      delete headers.Range;
      response = await this.store.dispatch('request', { link: Object.assign({}, link, { headers }), ref: this.data, download: true, axiosOptions });
    }
    const contentType = getHeader(response, 'content-type');
    if (contentType) {
      this.contentType = contentType;
    }
    if (this.size === null && method === 'GET' && response.status === 200 && !getHeader(response, 'content-encoding') && isSameOrigin(this.url)) {
      this.size = toNumber(getHeader(response, 'content-length'));
    }
    return response;
  }

  /**
   * Requests the size of the file through a HEAD request, if not known yet.
   */
  async getSize(signal) {
    if (this.size === null) {
      try {
        const response = await this.request({ method: 'HEAD', signal });
        this.size = toNumber(getHeader(response, 'content-length'));
      } catch (error) {
        if (isAbortError(error)) {
          throw error;
        }
      }
    }
    return this.size;
  }

  getCharset() {
    return parseMediaType(this.contentType)?.parameters.charset ?? parseMediaType(this.data.type)?.parameters.charset ?? null;
  }

  /**
   * Returns the stream of the whole file.
   */
  async stream(signal) {
    if (this.size === 0) {
      return new Blob([]).stream();
    }
    const response = await this.request({ signal });
    return response.data;
  }

  updateSizeFromRange(response) {
    const match = String(getHeader(response, 'content-range') || '').match(/\/(\d+)$/);
    if (match) {
      this.size = toNumber(match[1]);
    }
  }

  /**
   * Returns the stream of the first `length` bytes and whether the server sent only these bytes.
   * Servers that don't support ranges send the whole file, the caller has to stop reading.
   * With `gunzip`, gzip-compressed files are decompressed and `gzip` is `true`.
   */
  async streamStart(length, signal, { gunzip = false } = {}) {
    const empty = { stream: new Blob([]).stream(), partial: true, gzip: false };
    if (this.size === 0) {
      return empty;
    }
    let response;
    try {
      response = await this.request({ range: `0-${length - 1}`, signal });
    } catch (error) {
      if (error?.response?.status !== 416) {
        throw error;
      }
      // Only empty files can't satisfy a range from byte 0, other origins may hide Content-Range
      this.updateSizeFromRange(error.response);
      if (this.size) {
        throw error;
      }
      this.size = 0;
      if (error.response.data instanceof ReadableStream) {
        error.response.data.cancel().catch(() => {});
      }
      return empty;
    }
    const partial = response.status === 206;
    if (partial) {
      this.updateSizeFromRange(response);
    }
    return decompress({ stream: response.data, partial }, gunzip);
  }

  /**
   * Returns a stream of the whole file that requests the next part only when it's read.
   * Browsers download a response completely even if it isn't read, so it's requested in parts.
   * Returns `partial: false` if the server doesn't support ranges and sends the whole file at once.
   * With `gunzip`, gzip-compressed files are decompressed and `gzip` is `true`.
   */
  async streamInParts(partSize, signal, { gunzip = false } = {}) {
    return decompress(await this.streamRawInParts(partSize, signal), gunzip);
  }

  async streamRawInParts(partSize, signal) {
    const first = await this.streamStart(partSize, signal);
    if (!first.partial) {
      return first;
    }
    let reader = first.stream.getReader();
    let offset = 0;
    let partEnd = partSize;
    const source = this;
    const stream = new ReadableStream({
      async pull(controller) {
        for (;;) {
          // eslint-disable-next-line no-await-in-loop
          const { value, done } = await reader.read();
          if (!done) {
            offset += value.length;
            controller.enqueue(value);
            return;
          }
          if (offset < partEnd || (source.size !== null && offset >= source.size)) {
            controller.close();
            return;
          }
          partEnd = offset + partSize;
          let response;
          try {
            // eslint-disable-next-line no-await-in-loop
            response = await source.request({ range: `${offset}-${partEnd - 1}`, signal });
          } catch (error) {
            if (error?.response?.status === 416) {
              controller.close();
              return;
            }
            throw error;
          }
          if (response.status !== 206) {
            throw new RangeNotSupportedError(response);
          }
          // Parts are read one after the other, pull() isn't called again before it resolves
          // eslint-disable-next-line require-atomic-updates
          reader = response.data.getReader();
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      }
    }, { highWaterMark: 0 });
    return { stream, partial: true };
  }

  // Some servers answer 416 for files they can't serve in parts, e.g. archives that are created on the fly
  async rangeRequest(range, signal) {
    let response;
    try {
      response = await this.request({ range, signal });
    } catch (error) {
      if (error?.response?.status === 416) {
        throw new RangeNotSupportedError(error.response);
      }
      throw error;
    }
    if (response.status !== 206) {
      throw new RangeNotSupportedError(response);
    }
    return response;
  }

  /**
   * Returns the stream of the bytes in [start, end).
   * Throws a RangeNotSupportedError if the server sends the whole file instead.
   */
  async streamRange(start, end, signal) {
    return (await this.rangeRequest(`${start}-${end - 1}`, signal)).data;
  }

  /**
   * Returns the last bytes of the file and their position, which is `null` if the server doesn't expose it.
   */
  async readSuffix(length, signal) {
    const response = await this.rangeRequest(`-${length}`, signal);
    const match = String(getHeader(response, 'content-range') || '').match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
    if (match) {
      this.size = toNumber(match[3]);
    }
    const bytes = await readExactly(response.data, length);
    return { bytes, start: match ? toNumber(match[1]) : null };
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
    const opened = await this.openStream(signal);
    const { head, stream } = await peekStream(opened.stream, 3);
    this.reader = new TextStreamReader(stream, {
      maxBytes: this.maxBytes,
      charset: getBomCharset(head) ?? opened.charset,
      getTotal: () => this.source.size
    });
    const text = await this.reader.read(this.maxBytes);
    const { bytes, truncated } = this.reader;
    this.reader.close();
    return this.transform({ text, bytes, truncated });
  }

  // Readers can override it, e.g. to read the charset from the file
  async openStream(signal) {
    return { stream: await this.source.stream(signal), charset: this.source.getCharset() };
  }

  transform(content) {
    return content;
  }

  close() {
    this.reader?.close();
  }

}

/**
 * Random access to a remote file through HTTP range requests.
 */
export class HttpRangeReader {

  constructor(source, signal) {
    this.source = source;
    this.signal = signal;
  }

  get size() {
    return this.source.size;
  }

  async read(start, end) {
    const stream = await this.source.streamRange(start, end, this.signal);
    return readExactly(stream, end - start);
  }

  async readTail(length) {
    if (this.size === null) {
      return this.source.readSuffix(length, this.signal);
    }
    const start = Math.max(0, this.size - length);
    return { bytes: await this.read(start, this.size), start };
  }

  stream(start, end) {
    return this.source.streamRange(start, end, this.signal);
  }

}
