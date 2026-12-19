function isWhitespace(char) {
  return char === ' ' || char === '\t' || char === '\n' || char === '\r';
}

function nextNonWhitespace(text, start) {
  let i = start;
  while (i < text.length && isWhitespace(text[i])) {
    i++;
  }
  return i;
}

/**
 * Indents JSON token by token without parsing it, so that incomplete or invalid documents can be printed, too.
 * Values are kept as they are, e.g. numbers that JavaScript can't represent exactly.
 */
export function prettyPrintJson(text, indent = '  ') {
  const parts = [];
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') {
        end += text[end] === '\\' ? 2 : 1;
      }
      parts.push(text.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    if (char === '{' || char === '[') {
      const next = nextNonWhitespace(text, i + 1);
      if (text[next] === (char === '{' ? '}' : ']')) {
        parts.push(char + text[next]);
        i = next + 1;
        continue;
      }
      depth++;
      parts.push(char, '\n', indent.repeat(depth));
    }
    else if (char === '}' || char === ']') {
      depth = Math.max(0, depth - 1);
      parts.push('\n', indent.repeat(depth), char);
    }
    else if (char === ',') {
      parts.push(',\n', indent.repeat(depth));
    }
    else if (char === ':') {
      parts.push(': ');
    }
    else if (!isWhitespace(char)) {
      parts.push(char);
    }
    i++;
  }
  return parts.join('');
}
