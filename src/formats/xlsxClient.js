import DataTypes from '@radiantearth/stac-fields/datatypes';
import I18N from '@radiantearth/stac-fields/I18N';
import TableProvider from '../tables/TableProvider.js';

// read-excel-file returns times without a date on this day
const TIME_ONLY_DATE = '1899-12-31';
const TIME_PARTS = ['hour', 'minute', 'second', 'dayPeriod'];

// Like the metadata, but without time zone, as spreadsheets have none
function formatDate(date) {
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const iso = date.toISOString();
  const parts = I18N.dateTimeFormatter.formatToParts(date);
  // Before the dates at midnight, as times at midnight have no date either
  if (iso.startsWith(TIME_ONLY_DATE)) {
    const start = parts.findIndex(part => TIME_PARTS.includes(part.type));
    const end = parts.findLastIndex(part => TIME_PARTS.includes(part.type));
    return parts.slice(start, end + 1).map(part => part.value).join('');
  }
  if (iso.endsWith('T00:00:00.000Z')) {
    return I18N.dateFormatter.format(date);
  }
  const zone = parts.findIndex(part => part.type === 'timeZoneName');
  if (zone > 0 && parts[zone - 1].type === 'literal') {
    parts.splice(zone - 1, 2);
  }
  else if (zone >= 0) {
    parts.splice(zone, 1);
  }
  return parts.map(part => part.value).join('').trim();
}

// Numbers stay as stored, localized separators would also apply to years and IDs
export function formatCell(value) {
  if (value === null || typeof value === 'undefined') {
    return '';
  }
  if (typeof value === 'boolean') {
    return DataTypes.boolean(value);
  }
  if (value instanceof Date) {
    return formatDate(value);
  }
  return String(value);
}

function createWorker() {
  return new Worker(new URL('./xlsx.worker.js', import.meta.url), { type: 'module' });
}

function abortError() {
  return new DOMException('The operation was aborted', 'AbortError');
}

/**
 * Reads XLSX files in a worker, which keeps the data until it's terminated.
 */
export class XlsxClient {

  constructor(worker = createWorker()) {
    this.worker = worker;
    this.pending = new Map();
    this.id = 0;
    this.worker.onmessage = ({ data }) => {
      const request = this.pending.get(data.id);
      if (!request) {
        return;
      }
      this.pending.delete(data.id);
      if (data.error) {
        request.reject(Object.assign(new Error(data.error.message), { code: data.error.code }));
      }
      else {
        request.resolve(data.result);
      }
    };
    // e.g. if the worker can't be loaded
    this.worker.onerror = event => this.rejectAll(new Error(event?.message || 'The spreadsheet can\'t be read'));
  }

  call(message, signal = null) {
    if (signal?.aborted) {
      return Promise.reject(abortError());
    }
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      signal?.addEventListener('abort', () => {
        if (this.pending.delete(id)) {
          reject(abortError());
        }
      }, { once: true });
      this.worker.postMessage({ id, ...message });
    });
  }

  open(blob, limits) {
    return this.call({ type: 'open', blob, limits });
  }

  getRows(sheet, start, end, signal) {
    return this.call({ type: 'rows', sheet, start, end }, signal);
  }

  rejectAll(error) {
    for (const request of this.pending.values()) {
      request.reject(error);
    }
    this.pending.clear();
  }

  terminate() {
    this.worker.terminate();
    this.rejectAll(abortError());
  }

}

export class SheetProvider extends TableProvider {

  constructor(client, index, sheet) {
    super();
    this.client = client;
    this.index = index;
    this.sheet = sheet;
    this.truncatedColumns = sheet.truncatedColumns;
    this.truncatedFields = sheet.truncatedFields;
    this.complete = true;
    this.setHeader(sheet.hasHeader);
  }

  setHeader(hasHeader) {
    const sheet = this.sheet;
    this.hasHeader = hasHeader;
    this.offset = hasHeader ? 1 : 0;
    this.columns = Array.from({ length: sheet.columnCount }, (_, i) => ({ name: hasHeader ? formatCell(sheet.header[i]) || null : null }));
    this.rowCount = Math.max(0, sheet.rowCount - this.offset);
    this.totalRows = this.rowCount;
    this.changed();
  }

  getRows(start, end, signal) {
    end = Math.min(end, this.rowCount);
    if (start >= end) {
      return Promise.resolve([]);
    }
    return this.client.getRows(this.index, start + this.offset, end + this.offset, signal)
      .then(rows => rows.map(row => row.map(formatCell)));
  }

}
