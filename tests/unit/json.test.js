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

test('prints incomplete and invalid documents without failing', () => {
  expect(prettyPrintJson('{"a": [1, {"b": "tr')).toBe('{\n  "a": [\n    1,\n    {\n      "b": "tr');
  expect(prettyPrintJson('}} {')).toBe('\n}\n}{\n  ');
});
