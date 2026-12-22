import { afterAll, expect, test } from 'vitest';
import I18N from '@radiantearth/stac-fields/I18N';
import { formatCell } from '../../src/formats/xlsxClient.js';

afterAll(() => I18N.setLocales([]));

test('formats cell values like the metadata', () => {
  I18N.setLocales(['en-US']);
  expect(formatCell(null)).toBe('');
  expect(formatCell('<i>x</i>')).toBe('<i>x</i>');
  // Numbers stay as stored, e.g. years
  expect(formatCell(1975)).toBe('1975');
  expect(formatCell(0.1)).toBe('0.1');
  expect(formatCell(true)).toBe('✔️');
  expect(formatCell(false)).toBe('❌');
  expect(formatCell(new Date('2024-02-29T00:00:00Z'))).toBe('2/29/2024');
  expect(formatCell(new Date('2024-02-29T13:05:09Z'))).toBe('2/29/2024, 1:05:09 PM');
  expect(formatCell(new Date('1899-12-31T06:30:00Z'))).toBe('6:30:00 AM');
  expect(formatCell(new Date('1899-12-31T00:00:00Z'))).toBe('12:00:00 AM');
  expect(formatCell(new Date(NaN))).toBe('');
});

test('formats dates in the language of the user', () => {
  I18N.setLocales(['de']);
  expect(formatCell(new Date('2024-02-29T00:00:00Z'))).toBe('29.2.2024');
  expect(formatCell(new Date('2024-02-29T13:05:09Z'))).toBe('29.2.2024, 13:05:09');
  expect(formatCell(new Date('1899-12-31T06:30:00Z'))).toBe('6:30:00');
  expect(formatCell(new Date('1899-12-31T00:00:00Z'))).toBe('0:00:00');
});
