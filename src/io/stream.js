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
