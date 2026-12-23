import { expect, test } from 'vitest';
import { prettyPrintXml } from '../../src/formats/xml.js';

test('indents elements and keeps text-only elements on one line', () => {
  const xml = '<?xml version="1.0"?><!-- c --><a x="1 > 0"><b>text</b><c/><d><e></e></d><![CDATA[<raw>]]></a>';
  expect(prettyPrintXml(xml)).toBe([
    '<?xml version="1.0"?>',
    '<!-- c -->',
    '<a x="1 > 0">',
    '  <b>text</b>',
    '  <c/>',
    '  <d>',
    '    <e></e>',
    '  </d>',
    '  <![CDATA[<raw>]]>',
    '</a>'
  ].join('\n'));
});

test('removes whitespace between elements and handles doctypes with internal subsets', () => {
  const xml = '<!DOCTYPE a [<!ENTITY x "y">]>\n<a>\n  <b>  t  </b>\n</a>\n';
  expect(prettyPrintXml(xml)).toBe('<!DOCTYPE a [<!ENTITY x "y">]>\n<a>\n  <b>t</b>\n</a>');
});

test('returns the text as it is if the result gets too long', () => {
  const nested = `${'<a>'.repeat(2000)}${'</a>'.repeat(2000)}`;
  expect(prettyPrintXml(nested, 100000)).toBe(nested);
  expect(prettyPrintXml('<a><b/></a>', 100)).toBe('<a>\n  <b/>\n</a>');
});

test('prints incomplete documents', () => {
  expect(prettyPrintXml('<a><b>1</b><c attr="x')).toBe('<a>\n  <b>1</b>\n  <c attr="x');
});
