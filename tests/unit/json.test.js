import { expect, test } from 'vitest';
import { prettyPrintJson } from '../../src/formats/json.js';

test('indents objects and arrays and keeps empty ones on one line', () => {
  expect(prettyPrintJson('{"a":[1,{}],"b":{"c":[]},"d":null}')).toBe([
    '{',
    '  "a": [',
    '    1,',
    '    {}',
    '  ],',
    '  "b": {',
    '    "c": []',
    '  },',
    '  "d": null',
    '}'
  ].join('\n'));
});

test('keeps strings and numbers as they are', () => {
  expect(prettyPrintJson('[ "a, \\"b\\": [c]", 12345678901234567890 , 1e400 ]')).toBe('[\n  "a, \\"b\\": [c]",\n  12345678901234567890,\n  1e400\n]');
});

test('returns the text as it is if the result gets too long', () => {
  const nested = `${'['.repeat(2000)}1${']'.repeat(2000)}`;
  expect(prettyPrintJson(nested, 100000)).toBe(nested);
  expect(prettyPrintJson('[1,2]', 12)).toBe('[\n  1,\n  2\n]');
  expect(prettyPrintJson('[1,2]', 11)).toBe('[1,2]');
  expect(prettyPrintJson('{"a":1}', 12)).toBe('{\n  "a": 1\n}');
  expect(prettyPrintJson('{"a":1}', 11)).toBe('{"a":1}');
});

test('prints incomplete and invalid documents without failing', () => {
  expect(prettyPrintJson('{"a": [1, {"b": "tr')).toBe('{\n  "a": [\n    1,\n    {\n      "b": "tr');
  expect(prettyPrintJson('}} {')).toBe('\n}\n}{\n  ');
});
