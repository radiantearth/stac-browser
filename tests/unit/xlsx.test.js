import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHandler, openWorkbook, scanCellRange } from '../../src/formats/xlsx.js';

// basic.xlsx: sheet "Data" with a header row, dates, times, booleans, formulas and a string with HTML, sheet "Notes" with text
const BASIC = new Blob([readFileSync(new URL('../fixtures/files/basic.xlsx', import.meta.url))]);
// sparse.xlsx: a cell in A1 and one in the last cell of a sheet (XFD1048576)
const SPARSE = new Blob([readFileSync(new URL('../fixtures/files/sparse.xlsx', import.meta.url))]);
const ZIP = new Blob([readFileSync(new URL('../fixtures/files/basic.zip', import.meta.url))]);
const LIMITS = { maxBytes: 1024 * 1024, maxCells: 100000, maxColumns: 100 };

function textStream(text, chunkSize) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        controller.enqueue(bytes.slice(i, i + chunkSize));
      }
      controller.close();
    }
  });
}

describe('openWorkbook', () => {
  test('reads all sheets with their values', async () => {
    const workbook = await openWorkbook(BASIC, LIMITS);
    expect(workbook.sheets).toEqual([
      {
        name: 'Data', rowCount: 4, columnCount: 7, truncatedColumns: false, truncatedFields: false,
        header: ['id', 'name', 'date', 'time', 'active', 'value', 'double'], hasHeader: true
      },
      {
        name: 'Notes', rowCount: 2, columnCount: 1, truncatedColumns: false, truncatedFields: false,
        header: ['Note'], hasHeader: true
      }
    ]);
    expect(workbook.getRows(0, 1, 4)).toEqual([
      // Formulas are not evaluated, the stored value is shown
      [1, '<b>bold</b>', new Date('2024-01-01T00:00:00Z'), new Date('1899-12-31T12:00:00Z'), true, 3.5, 7],
      [2, 'Jane', new Date('2024-01-01T18:00:00Z'), null, false, -1, -2],
      // A formula without stored value is empty
      [3, 'Ünïcödé', null, null, null, 0.1, null]
    ]);
    expect(workbook.getRows(1, 0, 10)).toEqual([['Note'], ['Formulas show the stored values']]);
  });

  test('limits the columns', async () => {
    const workbook = await openWorkbook(BASIC, { ...LIMITS, maxColumns: 2 });
    expect(workbook.sheets[0]).toMatchObject({ rowCount: 4, columnCount: 2, truncatedColumns: true, header: ['id', 'name'] });
    expect(workbook.getRows(0, 0, 2)).toEqual([['id', 'name'], [1, '<b>bold</b>']]);
  });

  test('cuts off long values', async () => {
    const workbook = await openWorkbook(BASIC, { ...LIMITS, maxFieldLength: 3 });
    expect(workbook.sheets[0].truncatedFields).toBe(true);
    expect(workbook.getRows(0, 1, 2)[0][1]).toBe('<b>');
  });

  test('rejects files that expand to too much data', async () => {
    await expect(openWorkbook(BASIC, { ...LIMITS, maxBytes: 1000 })).rejects.toMatchObject({ code: 'tooLarge' });
    await expect(openWorkbook(SPARSE, LIMITS)).rejects.toMatchObject({ code: 'tooLarge' });
  });

  test('rejects files that are no spreadsheets', async () => {
    await expect(openWorkbook(ZIP, LIMITS)).rejects.toMatchObject({ code: 'invalid' });
    await expect(openWorkbook(new Blob(['id,name\n1,a\n']), LIMITS)).rejects.toMatchObject({ code: 'invalid' });
  });
});

test('the worker handler returns errors with their code', async () => {
  const handle = createHandler();
  expect(await handle({ id: 1, type: 'open', blob: SPARSE, limits: LIMITS })).toEqual({ id: 1, error: { message: 'tooLarge', code: 'tooLarge' } });
  const opened = await handle({ id: 2, type: 'open', blob: BASIC, limits: LIMITS });
  expect(opened.result.map(sheet => sheet.name)).toEqual(['Data', 'Notes']);
  expect(await handle({ id: 3, type: 'rows', sheet: 1, start: 1, end: 2 })).toEqual({ id: 3, result: [['Formulas show the stored values']] });
});

test('finds the last row and column with content in any chunk size', async () => {
  const xml = '<worksheet><sheetData><row r="2"><c r="B2" s="1"/><c r="C2"><v>1</v></c><c r=\'AC2\'><v>3</v></c></row>'
    + '<x:row r="7"><x:c r="AA7" t="s"><x:v>0</x:v></x:c><x:c><x:v>2</x:v></x:c></x:row>'
    + '<row><c r="ZZ8" s="1"/></row><row r="1000" s="2"/><cols><col min="1" max="16384"/></cols></sheetData></worksheet>';
  for (const size of [1, 3, 7, 64, xml.length]) {
    // eslint-disable-next-line no-await-in-loop
    expect(await scanCellRange(textStream(xml, size), Infinity), `chunk size ${size}`).toEqual({ rows: 7, columns: 29 });
  }
  expect(await scanCellRange(textStream(xml, 16), 80)).toEqual({ rows: 2, columns: 3 });
});

test('reads the reference attribute only', async () => {
  const xml = `<row r = "3"><c note=' r="A1"' r = 'C3'><v>1</v></c></row><row><c note=" r='A1'" r="AB5"><v>1</v></c></row>`;
  for (const size of [1, 5, xml.length]) {
    // eslint-disable-next-line no-await-in-loop
    expect(await scanCellRange(textStream(xml, size), Infinity), `chunk size ${size}`).toEqual({ rows: 5, columns: 28 });
  }
});

test('rejects cell references that it cannot read', async () => {
  for (const xml of ['<row r="1x"><c><v>1</v></c></row>', '<row><c r="XFD&#49;048576"><v>1</v></c></row>', '<row><c x=">" r="XFD1048576"><v>1</v></c></row>', '<row><c r="A1" r="XFD1048576"><v>1</v></c></row>', '<row><c r=XFD1048576><v>1</v></c></row>']) {
    // eslint-disable-next-line no-await-in-loop
    await expect(scanCellRange(textStream(xml, 7), Infinity), xml).rejects.toMatchObject({ code: 'invalid' });
  }
});

test('rejects tags that are too long to check', async () => {
  const xml = `<row><c${' '.repeat(6000)}r="XFD1048576"><v>1</v></c></row>`;
  await expect(scanCellRange(textStream(xml, 512), Infinity)).rejects.toMatchObject({ code: 'invalid' });
});
