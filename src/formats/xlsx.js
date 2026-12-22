import readXlsxFile from 'read-excel-file/universal-single-thread';
import { detectHeader } from './header.js';
import { BlobReader, ZipReader } from '@zip.js/zip.js/lib/zip-core-custom.js';

const SAMPLE_ROWS = 50;
const CELL_TAG = /<(?:[\w.-]+:)?(row|c)(\s[^>]*?)?(\/?)>/g;
const ATTRIBUTE = /\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const ROW_REF = /^\d+$/;
const CELL_REF = /^([A-Z]+)(\d+)$/;
const MAX_TAG_LENGTH = 4096;
// read-excel-file returns times without a date on this day
const TIME_ONLY_DATE = '1899-12-31';

export class XlsxError extends Error {

  constructor(code, message = code) {
    super(message);
    this.name = 'XlsxError';
    this.code = code;
  }

}

// The files that read-excel-file decompresses
function isXml(entry) {
  return !entry.directory && (entry.filename.endsWith('.xml') || entry.filename.endsWith('.xml.rels'));
}

function columnNumber(letters) {
  let number = 0;
  for (const char of letters) {
    number = number * 26 + char.charCodeAt(0) - 64;
  }
  return number;
}

// Attributes or references that can't be read could hide the size, e.g. at a ">" in a quoted value
function readReference(attributes, pattern) {
  let ref = null;
  let index = 0;
  ATTRIBUTE.lastIndex = 0;
  for (let match = ATTRIBUTE.exec(attributes); match; match = ATTRIBUTE.exec(attributes)) {
    index = ATTRIBUTE.lastIndex;
    if (match[1] === 'r') {
      if (ref !== null) {
        throw new XlsxError('invalid');
      }
      ref = match[2] ?? match[3];
    }
  }
  if (attributes.slice(index).trim()) {
    throw new XlsxError('invalid');
  }
  if (ref === null) {
    return null;
  }
  const match = ref.match(pattern);
  if (!match) {
    throw new XlsxError('invalid');
  }
  return match;
}

/**
 * Finds the last row and column with a cell that has content in the XML of a worksheet.
 * read-excel-file returns all rows and columns up to these, also the empty ones.
 */
export async function scanCellRange(stream, maxBytes) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  let row = 0;
  let col = 0;
  let rows = 0;
  let columns = 0;
  try {
    while (bytes < maxBytes) {
      // eslint-disable-next-line no-await-in-loop
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      // Like read-excel-file, which doesn't read more than the size from the archive
      const chunk = bytes + value.length > maxBytes ? value.subarray(0, maxBytes - bytes) : value;
      bytes += chunk.length;
      text += decoder.decode(chunk, { stream: true });
      let end = 0;
      CELL_TAG.lastIndex = 0;
      for (let match = CELL_TAG.exec(text); match; match = CELL_TAG.exec(text)) {
        end = CELL_TAG.lastIndex;
        const attributes = match[2] || '';
        if (match[1] === 'row') {
          const ref = readReference(attributes, ROW_REF);
          row = ref ? Number(ref[0]) : row + 1;
          col = 0;
          continue;
        }
        const ref = readReference(attributes, CELL_REF);
        if (ref) {
          col = columnNumber(ref[1]);
          row = Number(ref[2]);
        }
        else {
          col++;
        }
        if (match[3] !== '/') {
          rows = Math.max(rows, row);
          columns = Math.max(columns, col);
        }
      }
      // Keeps an incomplete tag at the end for the next chunk, overlong tags could hide cells
      const open = text.lastIndexOf('<');
      const incomplete = open >= end && text.indexOf('>', open) < 0;
      if (incomplete && text.length - open > MAX_TAG_LENGTH) {
        throw new XlsxError('invalid');
      }
      text = incomplete ? text.slice(open) : '';
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return { rows, columns };
}

function pad(number, length = 2) {
  return String(number).padStart(length, '0');
}

// Only for detecting the header, the viewer formats the cells
function cellToText(value) {
  if (value === null || typeof value === 'undefined') {
    return '';
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return '';
    }
    const date = `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
    let time = `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}`;
    if (value.getUTCMilliseconds() > 0) {
      time += `.${pad(value.getUTCMilliseconds(), 3)}`;
    }
    if (date === TIME_ONLY_DATE) {
      return time;
    }
    return time === '00:00:00' ? date : `${date} ${time}`;
  }
  return String(value);
}

function padRow(row, columns) {
  const cells = new Array(columns);
  for (let i = 0; i < columns; i++) {
    cells[i] = row[i] ?? null;
  }
  return cells;
}

/**
 * Checks that read-excel-file can read an XLSX file without running out of memory.
 */
export async function checkWorkbook(blob, { maxBytes, maxCells }) {
  const entries = await new ZipReader(new BlobReader(blob), { useWebWorkers: false }).getEntries();
  const xmlEntries = entries.filter(isXml);
  // read-excel-file (fflate) doesn't extract more than the sizes from the archive
  const xmlBytes = xmlEntries.reduce((sum, entry) => sum + entry.uncompressedSize, 0);
  if (xmlBytes > maxBytes) {
    throw new XlsxError('tooLarge');
  }
  let cells = 0;
  for (const entry of xmlEntries) {
    const { readable, writable } = new TransformStream();
    // zip.js aborts the stream on errors, except for errors before it starts writing
    entry.getData(writable, { useWebWorkers: false }).catch(error => writable.abort(error).catch(() => {}));
    // eslint-disable-next-line no-await-in-loop
    const range = await scanCellRange(readable, entry.uncompressedSize);
    cells += range.rows * range.columns;
    if (cells > maxCells) {
      throw new XlsxError('tooLarge');
    }
  }
}

/**
 * Reads an XLSX file with read-excel-file, after checking that its contents fit into the limits.
 * Returns the sheets without their data and a function to get rows of a sheet.
 */
export async function openWorkbook(blob, { maxBytes, maxCells, maxColumns, maxFieldLength = Infinity }) {
  try {
    await checkWorkbook(blob, { maxBytes, maxCells });
  } catch (error) {
    throw error instanceof XlsxError ? error : new XlsxError('invalid', error?.message);
  }

  let workbook;
  try {
    workbook = await readXlsxFile(blob, { trim: false });
  } catch (error) {
    if (['InvalidInputError', 'InvalidSpreadsheetError', 'SheetNotFoundError'].includes(error?.name)) {
      throw new XlsxError('invalid', error.message);
    }
    throw error;
  }

  const sheets = workbook.map(({ sheet, data }) => {
    const columnCount = data.reduce((max, row) => Math.max(max, row.length), 0);
    const columns = Math.min(columnCount, maxColumns);
    let truncatedFields = false;
    for (const row of data) {
      for (let i = 0; i < row.length; i++) {
        if (typeof row[i] === 'string' && row[i].length > maxFieldLength) {
          row[i] = row[i].slice(0, maxFieldLength);
          truncatedFields = true;
        }
      }
    }
    const sample = data.slice(0, SAMPLE_ROWS).map(row => padRow(row, columns).map(cellToText));
    return {
      data,
      info: {
        name: sheet,
        rowCount: data.length,
        columnCount: columns,
        truncatedColumns: columnCount > maxColumns,
        truncatedFields,
        header: data.length > 0 ? padRow(data[0], columns) : [],
        hasHeader: detectHeader(sample)
      }
    };
  });

  return {
    sheets: sheets.map(sheet => sheet.info),
    getRows(index, start, end) {
      const sheet = sheets[index];
      return sheet.data.slice(start, end).map(row => padRow(row, sheet.info.columnCount));
    }
  };
}

export function createHandler() {
  let workbook = null;
  return async ({ id, type, ...args }) => {
    try {
      let result;
      if (type === 'open') {
        workbook = await openWorkbook(args.blob, args.limits);
        result = workbook.sheets;
      }
      else if (type === 'rows') {
        result = workbook.getRows(args.sheet, args.start, args.end);
      }
      return { id, result };
    } catch (error) {
      return { id, error: { message: error?.message || String(error), code: error?.code ?? null } };
    }
  };
}
