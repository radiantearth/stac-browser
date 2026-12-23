/**
 * Returns the text of a cell, as shown in the table.
 */
export function cellToText(value, column) {
  if (typeof column?.format === 'function') {
    return String(column.format(value));
  }
  if (value === null || typeof value === 'undefined') {
    return '';
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, (key, v) => typeof v === 'bigint' ? v.toString() : v);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/**
 * Data source for the VirtualTable component.
 *
 * Implementations set the properties below and dispatch a `change` event when they change,
 * e.g. when a streaming provider has read more rows. Rows are requested by index range,
 * so providers can read them sequentially (e.g. CSV) or with random access (e.g. Parquet row groups).
 *
 * - `columns`: Array of `{ name: string|null, type?: string, format?: function(value): string, maxChars?: number, searchable?: boolean, align?: 'end' }`.
 *   Assign a new array only if the columns or all rows changed, the table then requests all rows again.
 * - `rowCount`: Number of rows that can be requested now. Streaming providers increase it while loading.
 * - `totalRows`: Number of rows of the source, `null` if unknown.
 * - `totalRowsEstimated`: `true` if `totalRows` is an estimate.
 * - `complete`: `true` if `rowCount` doesn't increase anymore.
 * - `truncated`: `true` if the source has more rows than the provider makes available (e.g. due to a limit).
 * - `loading`: `true` while the provider reads data, e.g. in the background.
 * - `error`: An error that stopped loading, `null` otherwise.
 * - `hasHeader`: Whether the first row contains the column names, `null` if the format defines the column names.
 * - `columnar`: `true` if the provider reads columns separately (e.g. Parquet), the table then requests only the visible columns.
 *
 * Optional for the table viewer: `truncatedColumns`, `truncatedFields` (long values cut off),
 * `bytesRead` and `truncatedBytes` (stopped at the byte limit).
 */
export default class TableProvider extends EventTarget {

  constructor() {
    super();
    this.columns = [];
    this.rowCount = 0;
    this.totalRows = null;
    this.totalRowsEstimated = false;
    this.complete = false;
    this.truncated = false;
    this.loading = false;
    this.error = null;
    this.hasHeader = null;
  }

  /**
   * Loads the metadata, e.g. the columns and the number of rows.
   */
  async open(signal) {
  }

  /**
   * Returns the rows in [start, end) as arrays of values in the order of the columns.
   * Fewer rows are returned at the end of the data. Requesting rows after `rowCount` lets
   * streaming providers load more rows. The signal aborts waiting for the rows.
   * With `options.columns` (`[first, last)`, only for columnar providers) the rows contain only these columns.
   */
  async getRows(start, end, signal, options) { // eslint-disable-line require-await
    return [];
  }

  /**
   * Switches whether the first row contains the column names.
   */
  setHeader(hasHeader) {
  }

  /**
   * Stops all requests and frees resources.
   */
  close() {
  }

  changed() {
    this.dispatchEvent(new Event('change'));
  }

}

/**
 * Provider for rows that are available in memory.
 */
export class ArrayTableProvider extends TableProvider {

  constructor(columns, rows) {
    super();
    this.columns = columns;
    this.rows = rows;
    this.rowCount = rows.length;
    this.totalRows = rows.length;
    this.complete = true;
  }

  async getRows(start, end) { // eslint-disable-line require-await
    return this.rows.slice(start, end);
  }

}

/**
 * Provider for the rows of another provider that contain a text, only the rows that the other provider has loaded are searched.
 */
export class FilteredTableProvider extends TableProvider {

  constructor(source, query, { pageSize = 1000 } = {}) {
    super();
    this.source = source;
    this.query = query.trim().toLowerCase();
    this.pageSize = pageSize;
    this.columns = source.columns;
    this.hasHeader = source.hasHeader;
    this.rows = [];
    this.complete = true;
    this.abortController = new AbortController();
  }

  matches(row) {
    return this.columns.some((column, i) => column.searchable !== false && cellToText(row[i], column).toLowerCase().includes(this.query));
  }

  async open() {
    const { signal } = this.abortController;
    const total = this.source.rowCount;
    this.loading = true;
    this.changed();
    try {
      for (let start = 0; start < total; start += this.pageSize) {
        // eslint-disable-next-line no-await-in-loop
        const rows = await this.source.getRows(start, Math.min(start + this.pageSize, total), signal);
        if (signal.aborted) {
          return;
        }
        for (const row of rows) {
          if (this.matches(row)) {
            this.rows.push(row);
          }
        }
        this.rowCount = this.rows.length;
        this.changed();
      }
    } finally {
      this.loading = false;
      this.totalRows = this.rowCount;
      this.changed();
    }
  }

  async getRows(start, end) { // eslint-disable-line require-await
    return this.rows.slice(start, end);
  }

  close() {
    this.abortController.abort();
  }

}
