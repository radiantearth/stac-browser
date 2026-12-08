import * as commonmark from 'commonmark';

// ---------------------------------------------------------------------------
// Markdown rendering: CommonMark (safe mode, no raw HTML) + GFM tables,
// which the agent often uses but CommonMark doesn't support.
// ---------------------------------------------------------------------------

const NUMERIC = /^[~≈<>+\-−]?\s*[\d.,'\s]+\s*(%|ha|km²|km2|m²|m2)?$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function renderCommonMark(text) {
  const reader = new commonmark.Parser();
  const writer = new commonmark.HtmlRenderer({ safe: true, smart: true });
  return writer.render(reader.parse(text));
}

function renderInline(text) {
  return renderCommonMark(text).trim().replace(/^<p>/, '').replace(/<\/p>$/, '');
}

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim());
}

function renderTable(lines) {
  const header = splitRow(lines[0]);
  const aligns = splitRow(lines[1]).map(cell => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) {
      return 'center';
    }
    if (right) {
      return 'right';
    }
    return left ? 'left' : null;
  });
  const cell = (tag, content, i) => {
    const style = aligns[i] ? ` style="text-align:${aligns[i]}"` : '';
    // don't break numbers like "207,654" or "~1,169.5 km²"
    const nowrap = NUMERIC.test(content) ? ' class="text-nowrap"' : '';
    return `<${tag}${style}${nowrap}>${renderInline(content)}</${tag}>`;
  };
  const head = `<tr>${header.map((c, i) => cell('th', c, i)).join('')}</tr>`;
  const body = lines.slice(2).map(line => `<tr>${splitRow(line).map((c, i) => cell('td', c, i)).join('')}</tr>`).join('');
  return `<div class="table-responsive"><table class="table table-sm table-striped"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}

export function renderMarkdown(markdown) {
  const lines = String(markdown || '').split('\n');
  const html = [];
  let text = [];
  const flush = () => {
    if (text.length > 0) {
      html.push(renderCommonMark(text.join('\n')));
      text = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('|') && i + 1 < lines.length && TABLE_SEPARATOR.test(lines[i + 1])) {
      flush();
      const table = [lines[i], lines[i + 1]];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        table.push(lines[i]);
        i++;
      }
      i--;
      html.push(renderTable(table));
    }
    else {
      text.push(lines[i]);
    }
  }
  flush();
  return html.join('');
}
