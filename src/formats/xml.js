function findTagEnd(text, start) {
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === quote) {
        quote = null;
      }
    }
    else if (char === '"' || char === '\'') {
      quote = char;
    }
    else if (char === '>') {
      return i + 1;
    }
  }
  return text.length;
}

function findDoctypeEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '[') {
      depth++;
    }
    else if (text[i] === ']') {
      depth--;
    }
    else if (text[i] === '>' && depth <= 0) {
      return i + 1;
    }
  }
  return text.length;
}

function findEnd(text, start, terminator) {
  const pos = text.indexOf(terminator, start);
  return pos < 0 ? text.length : pos + terminator.length;
}

/**
 * Splits XML into tokens without validating it, so that incomplete documents can be tokenized, too.
 */
export function tokenizeXml(text) {
  const tokens = [];
  let pos = 0;
  while (pos < text.length) {
    if (text[pos] !== '<') {
      const end = text.indexOf('<', pos);
      const stop = end < 0 ? text.length : end;
      tokens.push({ type: 'text', value: text.slice(pos, stop) });
      pos = stop;
      continue;
    }
    let end;
    let type;
    if (text.startsWith('<!--', pos)) {
      type = 'comment';
      end = findEnd(text, pos + 4, '-->');
    }
    else if (text.startsWith('<![CDATA[', pos)) {
      type = 'cdata';
      end = findEnd(text, pos + 9, ']]>');
    }
    else if (text.startsWith('<?', pos)) {
      type = 'pi';
      end = findEnd(text, pos + 2, '?>');
    }
    else if (text.startsWith('<!', pos)) {
      type = 'doctype';
      end = findDoctypeEnd(text, pos + 2);
    }
    else if (text[pos + 1] === '/') {
      type = 'close';
      end = findTagEnd(text, pos + 2);
    }
    else {
      end = findTagEnd(text, pos + 1);
      type = text[end - 2] === '/' && text[end - 1] === '>' ? 'empty' : 'open';
    }
    tokens.push({ type, value: text.slice(pos, end) });
    pos = end;
  }
  return tokens;
}

/**
 * Indents XML, one element per line. Elements that contain only text stay on one line.
 * Whitespace-only text between elements is removed, other text is trimmed.
 * Returns the text as it is if the result would be longer than `maxLength`, e.g. for deeply nested documents.
 */
export function prettyPrintXml(text, maxLength = Infinity, indent = '  ') {
  const tokens = tokenizeXml(text)
    .map(token => token.type === 'text' ? { ...token, value: token.value.trim() } : token)
    .filter(token => token.type !== 'text' || token.value.length > 0);
  const lines = [];
  let depth = 0;
  // The indentation and line breaks that are added
  let length = text.length;
  for (let i = 0; i < tokens.length; i++) {
    length += indent.length * Math.max(0, depth) + 1;
    if (length > maxLength) {
      return text;
    }
    const token = tokens[i];
    const pad = indent.repeat(Math.max(0, depth));
    if (token.type === 'open') {
      const next = tokens[i + 1];
      const after = tokens[i + 2];
      if (next && next.type === 'close') {
        lines.push(pad + token.value + next.value);
        i += 1;
      }
      else if (next && (next.type === 'text' || next.type === 'cdata') && after && after.type === 'close') {
        lines.push(pad + token.value + next.value + after.value);
        i += 2;
      }
      else {
        lines.push(pad + token.value);
        depth++;
      }
    }
    else if (token.type === 'close') {
      depth--;
      lines.push(indent.repeat(Math.max(0, depth)) + token.value);
    }
    else {
      lines.push(pad + token.value);
    }
  }
  return lines.join('\n');
}
