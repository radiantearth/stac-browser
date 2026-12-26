import { expect, test } from 'vitest';
import { DelimitedTextProvider } from '../../src/formats/csv.js';
import { detectHeader } from '../../src/formats/header.js';

function streamOf(text, chunkSize = 7) {
  const bytes = new TextEncoder().encode(text);
  let pos = 0;
  return new ReadableStream({
    pull(controller) {
      if (pos >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(pos, pos + chunkSize));
      pos += chunkSize;
    }
  }, { highWaterMark: 0 });
}

function csvLines(count) {
  let text = 'id;name\n';
  for (let i = 0; i < count; i++) {
    text += `${i};"name ${i}"\n`;
  }
  return text;
}

// Rows in front of the tested rows, so that these are parsed in chunks after the first part of the file
const FILLER_ROWS = 10000;
const FILLER = 'x,y,z\r\n'.repeat(FILLER_ROWS);

async function parse(text, { chunkSize = 7, filler = '', ...options } = {}) {
  const provider = new DelimitedTextProvider({ openStream: () => streamOf(filler + text, chunkSize), hasHeader: false, ...options });
  await provider.open();
  const rows = await provider.getRows(filler ? FILLER_ROWS : 0, 1000000);
  return { rows, provider };
}

async function detectDelimiter(text) {
  return (await parse(text, { chunkSize: 1024 })).provider.delimiter;
}

const RFC4180 = '﻿name,comment,value\r\n"Doe, John","He said ""hi""\r\nand left",1\r\nplain,,2\r\n"",x,3\r\nüber,"ä\r\nö",4';
const EXPECTED = [
  ['name', 'comment', 'value'],
  ['Doe, John', 'He said "hi"\r\nand left', '1'],
  ['plain', '', '2'],
  ['', 'x', '3'],
  ['über', 'ä\r\nö', '4']
];

test('parses quoted fields, escaped quotes, line breaks in fields, CRLF and a BOM', async () => {
  expect((await parse(RFC4180, { chunkSize: 1024 })).rows).toEqual(EXPECTED);
});

test('gives the same result for any chunk size', async () => {
  for (const size of [1, 2, 3, 5, 7, 13]) {
    // eslint-disable-next-line no-await-in-loop
    const { rows } = await parse(RFC4180.slice(1), { chunkSize: size, filler: FILLER });
    expect(rows, `chunk size ${size}`).toEqual(EXPECTED);
  }
});

test('handles LF, CR, CRLF and a trailing line break', async () => {
  const expected = [['a', 'b'], ['c', 'd'], ['e', 'f']];
  expect((await parse('a;b\nc;d\ne;f\n', { delimiter: ';' })).rows).toEqual(expected);
  expect((await parse('a;b\rc;d\re;f\r', { delimiter: ';' })).rows).toEqual(expected);
  expect((await parse('a;b\r\nc;d\r\ne;f', { delimiter: ';' })).rows).toEqual(expected);
});

test('uses the line break of the first part for the whole file', async () => {
  expect((await parse('a;b\nc;d\re;f\n', { delimiter: ';' })).rows).toEqual([['a', 'b'], ['c', 'd\re', 'f']]);
});

test('skips empty lines', async () => {
  expect((await parse('a,b\n\n\nc,d\n')).rows).toEqual([['a', 'b'], ['c', 'd']]);
});

test('reads the rest of the file as field if a quote is not closed', async () => {
  expect((await parse('a,b\r\n"c,d\r\ne,f\r\n', { filler: FILLER })).rows).toEqual([['a', 'b'], ['c,d\r\ne,f\r\n']]);
});

test('cuts off long fields and too many columns', async () => {
  const { rows, provider } = await parse(`${'x'.repeat(50)},b,c,d\n1,2,3,4`, { maxFieldLength: 10, maxColumns: 2 });
  expect(rows).toEqual([['x'.repeat(10), 'b'], ['1', '2']]);
  expect(provider.truncatedFields).toBe(true);
  expect(provider.truncatedColumns).toBe(true);
  expect(provider.columns).toHaveLength(2);
});

test('detects the delimiter', async () => {
  expect(await detectDelimiter('a,b,c\n1,2,3\n4,5,6\n')).toBe(',');
  expect(await detectDelimiter('a\tb\tc\n1\t2,5\t3\n4\t5\t6\n')).toBe('\t');
  expect(await detectDelimiter('a;b;c\n1,5;2,5;3\n4;5;6\n')).toBe(';');
  expect(await detectDelimiter('a|b\n1|2\n')).toBe('|');
  expect(await detectDelimiter('"x,y";b\n"1,2";2\n')).toBe(';');
  expect(await detectDelimiter('single column\nvalue\n')).toBe(',');
});

test('only guesses the delimiters that can be selected', async () => {
  expect(await detectDelimiter('a:b:c\n1:2:3\n')).toBe(',');
  const { provider } = await parse('a:b:c\n1:2:3\n', { delimiters: [':', ','] });
  expect(provider.delimiter).toBe(':');
});

test('detects headers', () => {
  expect(detectHeader([['id', 'lat', 'lon'], ['1', '47.1', '8.5'], ['2', '47.2', '8.6']])).toBe(true);
  expect(detectHeader([['1', '47.1', '8.5'], ['2', '47.2', '8.6']])).toBe(false);
  expect(detectHeader([['a', '', 'c'], ['1', '2', '3']])).toBe(false);
  expect(detectHeader([['a', 'a'], ['1', '2']])).toBe(false);
  expect(detectHeader([['name', 'city'], ['Anna', 'Bern'], ['Ben', 'Zug']])).toBe(true);
});

test('the provider detects delimiter and header and reads rows on demand', async () => {
  const text = csvLines(5000);
  const provider = new DelimitedTextProvider({ openStream: () => streamOf(text, 1024), size: text.length });
  await provider.open();
  expect(provider.delimiter).toBe(';');
  expect(provider.hasHeader).toBe(true);
  expect(provider.columns.map(c => c.name)).toEqual(['id', 'name']);
  expect(provider.complete).toBe(false);
  expect(provider.totalRowsEstimated).toBe(true);
  expect(provider.totalRows).toBeGreaterThan(4500);
  expect(provider.totalRows).toBeLessThan(5500);
  const loadedAfterOpen = provider.bytesRead;
  expect(loadedAfterOpen).toBeLessThan(text.length);

  expect(await provider.getRows(10, 12)).toEqual([['10', 'name 10'], ['11', 'name 11']]);
  expect(await provider.getRows(4998, 5010)).toEqual([['4998', 'name 4998'], ['4999', 'name 4999']]);
  expect(provider.complete).toBe(true);
  expect(provider.truncated).toBe(false);
  expect(provider.totalRows).toBe(5000);
  expect(provider.totalRowsEstimated).toBe(false);
});

test('the provider switches the header on and off', async () => {
  const provider = new DelimitedTextProvider({ openStream: () => streamOf('a,b\n1,2\n') });
  await provider.open();
  expect(provider.rowCount).toBe(1);
  provider.setHeader(false);
  expect(provider.rowCount).toBe(2);
  expect(provider.columns).toEqual([{ name: null }, { name: null }]);
  expect(await provider.getRows(0, 10)).toEqual([['a', 'b'], ['1', '2']]);
});

test('the provider stops at the cell limit', async () => {
  const provider = new DelimitedTextProvider({ openStream: () => streamOf(csvLines(500), 100), maxCells: 200 });
  await provider.open();
  const rows = await provider.getRows(0, 1000);
  expect(rows.length).toBe(100);
  expect(provider.rowCount).toBe(100);
  expect(provider.truncated).toBe(true);
  expect(provider.complete).toBe(true);
});

test('the provider reports the row kept for the header as cut off if the header is off', async () => {
  const provider = new DelimitedTextProvider({ openStream: () => streamOf(csvLines(100)), maxCells: 200 });
  await provider.open();
  await provider.getRows(0, 1000);
  expect([provider.rowCount, provider.totalRows, provider.truncated]).toEqual([100, 100, false]);
  provider.setHeader(false);
  expect([provider.rowCount, provider.totalRows, provider.truncated]).toEqual([100, 101, true]);
  expect(provider.totalRowsEstimated).toBe(false);
  provider.setHeader(true);
  expect(provider.truncated).toBe(false);
});

test('the provider stops at the byte limit, drops the incomplete row and cancels the stream', async () => {
  let cancelled = false;
  const source = streamOf(csvLines(500), 50).getReader();
  const stream = new ReadableStream({
    pull: async controller => {
      const { value, done } = await source.read();
      return done ? controller.close() : controller.enqueue(value);
    },
    cancel: () => {
      cancelled = true;
    }
  }, { highWaterMark: 0 });
  const provider = new DelimitedTextProvider({ openStream: () => stream, maxBytes: 1000 });
  await provider.open();
  const rows = await provider.getRows(0, 1000);
  expect(provider.truncated).toBe(true);
  expect(provider.bytesRead).toBe(1000);
  expect(rows[rows.length - 1][1]).toMatch(/^name \d+$/);
  expect(cancelled).toBe(true);
});

test('the provider reads decompressed streams and estimates no row count for them', async () => {
  const lines = csvLines(5000);
  const provider = new DelimitedTextProvider({ openStream: () => ({ stream: streamOf(lines, 1024), gzip: true }), size: 100 });
  await provider.open();
  expect(provider.gzip).toBe(true);
  expect(provider.complete).toBe(false);
  expect(provider.totalRows).toBe(null);
});

test('the provider is only loading while it reads rows', async () => {
  const provider = new DelimitedTextProvider({ openStream: () => streamOf(csvLines(20000), 1024) });
  const states = [];
  provider.addEventListener('change', () => states.push(provider.loading));
  await provider.open();
  expect(provider.loading).toBe(false);
  await provider.getRows(0, 10);
  expect(provider.loading).toBe(false);
  await provider.getRows(0, 6000);
  expect(states).toContain(true);
  expect(provider.loading).toBe(false);
  expect(provider.complete).toBe(false);
  await provider.getRows(0, 30000);
  expect(provider.loading).toBe(false);
  expect(provider.complete).toBe(true);
});

test('the provider stops loading if reading fails', async () => {
  let pulls = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (pulls++ < 3) {
        controller.enqueue(new TextEncoder().encode('a,b\n'.repeat(20000)));
      }
      else {
        controller.error(new Error('Network error'));
      }
    }
  }, { highWaterMark: 0 });
  const provider = new DelimitedTextProvider({ openStream: () => stream });
  await provider.open();
  await provider.getRows(0, 100000);
  expect(provider.loading).toBe(false);
  expect(provider.complete).toBe(true);
  expect(provider.error.message).toBe('Network error');
});
