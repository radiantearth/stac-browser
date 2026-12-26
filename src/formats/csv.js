import Papa from 'papaparse';
import TableProvider from '../tables/TableProvider.js';
import { getDecoder } from '../io/stream.js';
import { detectHeader } from './header.js';

// papaparse only accepts Node.js streams, it checks for `readable`, `read()` and `on()`.
// It parses each chunk synchronously when it's emitted and never pauses the input, so text is only emitted when rows are needed.
class TextChunks {

  constructor() {
    this.readable = true;
    this.listeners = {};
  }

  read() {
    return null;
  }

  on(event, listener) {
    (this.listeners[event] ||= []).push(listener);
    return this;
  }

  removeListener(event, listener) {
    this.listeners[event] = (this.listeners[event] || []).filter(l => l !== listener);
    return this;
  }

  pause() {}

  resume() {}

  emit(event, value) {
    for (const listener of this.listeners[event] || []) {
      listener(value);
    }
  }

}

/**
 * Parses delimited text (CSV, TSV, ...) with papaparse, the text can be passed in arbitrary chunks.
 * The delimiter is guessed from the first chunk if it's not given.
 * Fields longer than `maxFieldLength` and fields after `maxColumns` are cut off.
 */
class RowParser {

  constructor({ delimiter, delimiters, maxFieldLength, maxColumns }) {
    this.delimiter = delimiter;
    this.maxFieldLength = maxFieldLength;
    this.maxColumns = maxColumns;
    this.rows = [];
    this.truncatedFields = false;
    this.truncatedColumns = false;
    this.input = new TextChunks();
    Papa.parse(this.input, {
      delimiter: delimiter || '',
      delimitersToGuess: delimiters,
      skipEmptyLines: true,
      chunk: ({ data, meta }) => {
        this.delimiter = meta.delimiter;
        for (const row of data) {
          this.rows.push(this.limit(row));
        }
      }
    });
  }

  limit(row) {
    if (row.length > this.maxColumns) {
      row.length = this.maxColumns;
      this.truncatedColumns = true;
    }
    for (let i = 0; i < row.length; i++) {
      if (row[i].length > this.maxFieldLength) {
        row[i] = row[i].slice(0, this.maxFieldLength);
        this.truncatedFields = true;
      }
    }
    return row;
  }

  take() {
    const rows = this.rows;
    this.rows = [];
    return rows;
  }

  /**
   * Parses the next chunk of text and returns the rows that were completed.
   */
  push(text) {
    if (text.length > 0) {
      this.input.emit('data', text);
    }
    return this.take();
  }

  /**
   * Ends parsing and returns the last row, if any.
   */
  finish() {
    this.input.emit('end');
    return this.take();
  }

}

const SAMPLE_SIZE = 64 * 1024;
const SAMPLE_ROWS = 50;

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

/**
 * Table provider for delimited text (CSV, TSV, ...), which reads the file as stream
 * and parses it only as far as rows are requested.
 * Without `delimiter`, one of `delimiters` is guessed from the first part of the file.
 *
 * `openStream(signal)` returns a promise for a ReadableStream of the file contents
 * or for `{ stream, gzip, charset }`, gzip-compressed files must be decompressed already.
 * Reading stops after `maxCells` cells (rows × columns) or `maxBytes` bytes of text.
 */
export class DelimitedTextProvider extends TableProvider {

  constructor({ openStream, size = null, delimiter = null, delimiters = [',', ';', '\t', '|'], hasHeader = null, charset = null, maxCells = 1000000, maxBytes = 20 * 1024 * 1024, maxFieldLength = 1000, maxColumns = 500 }) {
    super();
    this.openStream = openStream;
    this.size = size;
    this.delimiter = delimiter;
    this.delimiters = delimiters;
    this.hasHeader = hasHeader;
    this.charset = charset;
    this.maxCells = maxCells;
    this.maxBytes = maxBytes;
    this.maxFieldLength = maxFieldLength;
    this.maxColumns = maxColumns;
    this.rows = [];
    this.columnCount = 0;
    this.bytesRead = 0;
    this.gzip = false;
    this.parser = null;
    this.reader = null;
    this.decoder = null;
    this.pending = null;
    this.finished = false;
    this.stopped = false;
    this.eager = false;
    this.abortController = new AbortController();
  }

  get truncatedFields() {
    return Boolean(this.parser?.truncatedFields);
  }

  get truncatedColumns() {
    return Boolean(this.parser?.truncatedColumns);
  }

  get maxRows() {
    return this.rowLimit(this.columnCount);
  }

  rowLimit(columns) {
    return Math.floor(this.maxCells / Math.max(1, columns));
  }

  get truncatedBytes() {
    return this.stopped && this.bytesRead >= this.maxBytes;
  }

  async open() {
    const opened = await this.openStream(this.abortController.signal);
    const { stream, gzip = false, charset = this.charset } = opened instanceof ReadableStream ? { stream: opened } : opened;
    this.gzip = gzip;
    this.reader = stream.getReader();
    this.decoder = getDecoder(charset);
    let sample = '';
    while (sample.length < SAMPLE_SIZE && !this.complete) {
      // eslint-disable-next-line no-await-in-loop
      const text = await this.readText();
      if (text === null) {
        break;
      }
      sample += text;
    }
    const { delimiter, delimiters, maxFieldLength, maxColumns } = this;
    this.parser = new RowParser({ delimiter, delimiters, maxFieldLength, maxColumns });
    this.addRows(this.parser.push(sample));
    this.finish();
    this.delimiter = this.parser.delimiter;
    if (this.hasHeader === null) {
      this.hasHeader = detectHeader(this.rows.slice(0, SAMPLE_ROWS));
    }
    this.update();
    if (this.eager) {
      this.getRows(0, this.maxRows).catch(() => {});
    }
  }

  // Returns the next chunk of text or null at the end
  async readText() {
    if (this.complete) {
      return null;
    }
    const { value, done } = await this.reader.read();
    if (done) {
      this.complete = true;
      return this.decoder.decode();
    }
    let chunk = value;
    if (this.bytesRead + chunk.length > this.maxBytes) {
      chunk = chunk.subarray(0, this.maxBytes - this.bytesRead);
      this.stop();
    }
    this.bytesRead += chunk.length;
    let text = this.decoder.decode(chunk, { stream: !this.stopped });
    if (this.stopped) {
      text = text.replace(/\uFFFD$/, '');
    }
    return text;
  }

  stop() {
    this.stopped = true;
    this.complete = true;
    this.reader.cancel().catch(() => {});
  }

  addRows(rows) {
    for (const row of rows) {
      // One more row in case the first row is the header
      if (this.rows.length >= this.rowLimit(Math.max(this.columnCount, row.length)) + 1) {
        if (!this.complete) {
          this.stop();
        }
        else {
          this.stopped = true;
        }
        break;
      }
      this.rows.push(row);
      if (row.length > this.columnCount) {
        this.columnCount = row.length;
      }
    }
  }

  setHeader(hasHeader) {
    this.hasHeader = hasHeader;
    this.update();
  }

  update() {
    const offset = this.hasHeader ? 1 : 0;
    const header = this.hasHeader ? this.rows[0] || [] : [];
    const columnsKey = `${this.hasHeader}:${this.columnCount}`;
    if (columnsKey !== this.columnsKey) {
      // A new array signals that the rows changed, so it's only created if needed
      this.columnsKey = columnsKey;
      this.columns = Array.from({ length: this.columnCount }, (_, i) => ({ name: header[i] || null }));
    }
    const rows = Math.max(0, this.rows.length - offset);
    this.rowCount = Math.min(this.maxRows, rows);
    // Without header, the row kept for the header can exceed the limit
    this.truncated = this.stopped || rows > this.rowCount;
    if (this.complete && !this.stopped) {
      this.totalRows = rows;
      this.totalRowsEstimated = false;
    }
    else if (this.size && !this.gzip && this.bytesRead > 0) {
      this.totalRows = Math.max(this.rowCount, Math.round(this.rowCount / this.bytesRead * this.size));
      this.totalRowsEstimated = true;
    }
    else {
      this.totalRows = null;
    }
    this.changed();
  }

  async loadMore(rowsNeeded) {
    let sinceYield = 0;
    while (this.rows.length < rowsNeeded && !this.complete) {
      // eslint-disable-next-line no-await-in-loop
      const text = await this.readText();
      if (text === null) {
        break;
      }
      this.addRows(this.parser.push(text));
      sinceYield += text.length;
      if (sinceYield > 1024 * 1024) {
        // Give the browser time to render while large amounts of data arrive quickly
        // eslint-disable-next-line no-await-in-loop
        await new Promise(resolve => {
          setTimeout(resolve, 0);
        });
        sinceYield = 0;
      }
    }
    this.finish();
    this.update();
  }

  finish() {
    // The last row of a truncated file is incomplete
    if (this.complete && !this.stopped && !this.finished) {
      this.finished = true;
      this.addRows(this.parser.finish());
    }
  }

  async getRows(start, end, signal = null) {
    const offset = this.hasHeader ? 1 : 0;
    const needed = Math.min(end, this.maxRows) + offset;
    if (this.rows.length < needed && !this.complete) {
      if (!this.pending) {
        this.loading = true;
        this.changed();
        this.pending = this.loadMore(needed + 1000).catch(error => {
          if (!this.abortController.signal.aborted) {
            this.error = error;
            this.complete = true;
          }
        }).finally(() => {
          this.pending = null;
          this.loading = false;
          this.changed();
        });
      }
      await this.pending;
      if (signal?.aborted) {
        throw abortError();
      }
      if (this.rows.length < needed && !this.complete) {
        return this.getRows(start, end, signal);
      }
    }
    return this.rows.slice(start + offset, Math.min(end, this.maxRows) + offset);
  }

  close() {
    this.abortController.abort();
    if (this.reader) {
      this.reader.cancel().catch(() => {});
    }
  }

}
