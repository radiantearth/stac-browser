const GZIP_MAGIC = [0x1f, 0x8b];

/**
 * Detects gzip-compressed data by its first bytes and decompresses it.
 * Data that the browser already decompressed (Content-Encoding) is passed through.
 */
export async function gunzipIfCompressed(stream) {
  const reader = stream.getReader();
  let first = await reader.read();
  // Make sure two bytes are available for the check
  while (!first.done && first.value.length < 2) {
    // eslint-disable-next-line no-await-in-loop
    const next = await reader.read();
    if (next.done) {
      break;
    }
    const merged = new Uint8Array(first.value.length + next.value.length);
    merged.set(first.value);
    merged.set(next.value, first.value.length);
    first = { done: false, value: merged };
  }
  const gzip = !first.done && first.value[0] === GZIP_MAGIC[0] && first.value[1] === GZIP_MAGIC[1];
  let pending = first;
  const restored = new ReadableStream({
    async pull(controller) {
      let result = pending;
      if (result) {
        pending = null;
      }
      else {
        result = await reader.read();
      }
      if (result.done) {
        controller.close();
      }
      else {
        controller.enqueue(result.value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    }
  });
  return {
    gzip,
    stream: gzip ? restored.pipeThrough(new DecompressionStream('gzip')) : restored
  };
}

// Like in browsers, a byte order mark overrides the charset of the response or the media type
export function getBomCharset(bytes) {
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    return 'utf-8';
  }
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return 'utf-16le';
  }
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
    return 'utf-16be';
  }
  return null;
}

/**
 * Reads at least `minBytes` from the start of a stream (fewer if it ends before),
 * and returns them together with a stream of all bytes.
 */
export async function peekStream(stream, minBytes) {
  const reader = stream.getReader();
  const chunks = [];
  let length = 0;
  let done = false;
  while (length < minBytes) {
    // eslint-disable-next-line no-await-in-loop
    const result = await reader.read();
    if (result.done) {
      done = true;
      break;
    }
    chunks.push(result.value);
    length += result.value.length;
  }
  const head = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    head.set(chunk, offset);
    offset += chunk.length;
  }
  const restored = new ReadableStream({
    start(controller) {
      if (head.length > 0) {
        controller.enqueue(head);
      }
      if (done) {
        controller.close();
      }
    },
    async pull(controller) {
      const result = await reader.read();
      if (result.done) {
        controller.close();
      }
      else {
        controller.enqueue(result.value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    }
  });
  return { head, stream: restored };
}

export function getDecoder(charset) {
  try {
    return new TextDecoder(charset || 'utf-8');
  } catch {
    return new TextDecoder('utf-8');
  }
}

/**
 * Reads a stream of bytes as text, part by part, and stops after `maxBytes`.
 * `getTotal()` returns the number of bytes of the stream if known, otherwise `null`.
 */
export class TextStreamReader {

  constructor(stream, { maxBytes, charset = null, getTotal = () => null }) {
    this.reader = stream.getReader();
    this.decoder = getDecoder(charset);
    this.maxBytes = maxBytes;
    this.getTotal = getTotal;
    this.bytes = 0;
    this.pending = null;
    this.done = false;
    this.stopped = false;
  }

  get more() {
    if (this.done || this.stopped || this.bytes >= this.maxBytes) {
      return false;
    }
    const total = this.getTotal();
    return Boolean(this.pending) || total === null || this.bytes < total;
  }

  get truncated() {
    if (this.done || this.bytes < this.maxBytes) {
      return false;
    }
    const total = this.getTotal();
    return Boolean(this.pending) || total === null || this.bytes < total;
  }

  /**
   * Reads the next `length` bytes and returns them as text.
   */
  async read(length) {
    const target = Math.min(this.bytes + length, this.maxBytes);
    let text = '';
    while (!this.done && !this.stopped && this.bytes < target) {
      let chunk = this.pending;
      this.pending = null;
      if (!chunk) {
        // eslint-disable-next-line no-await-in-loop
        const { value, done } = await this.reader.read();
        if (done) {
          text += this.decoder.decode();
          this.done = true;
          break;
        }
        chunk = value;
      }
      if (this.bytes + chunk.length > target) {
        this.pending = chunk.subarray(target - this.bytes);
        chunk = chunk.subarray(0, target - this.bytes);
      }
      this.bytes += chunk.length;
      text += this.decoder.decode(chunk, { stream: true });
    }
    if (!this.more) {
      this.close();
    }
    return text;
  }

  close() {
    if (!this.done && !this.stopped) {
      this.stopped = true;
      this.reader.cancel().catch(() => {});
    }
  }

}

/**
 * Reads a stream into a Blob and fails if it's larger than `maxBytes`.
 * Chunks are moved to Blobs regularly, which browsers can keep outside of the JS heap.
 */
export async function readBlob(stream, { maxBytes, onProgress = null }) {
  const reader = stream.getReader();
  const blobs = [];
  let batch = [];
  let batchSize = 0;
  let bytes = 0;
  try {
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      bytes += value.length;
      if (bytes > maxBytes) {
        const error = new Error(`The file is larger than ${maxBytes} bytes`);
        error.code = 'tooLarge';
        throw error;
      }
      batch.push(value);
      batchSize += value.length;
      if (batchSize >= 16 * 1024 * 1024) {
        blobs.push(new Blob(batch));
        batch = [];
        batchSize = 0;
      }
      if (onProgress) {
        onProgress(bytes);
      }
    }
  } catch (error) {
    reader.cancel().catch(() => {});
    throw error;
  }
  blobs.push(new Blob(batch));
  return new Blob(blobs);
}
