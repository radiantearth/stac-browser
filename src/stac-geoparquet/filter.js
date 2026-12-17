// Evaluates filters in CQL2 JSON on rows, and checks with row group statistics whether a filter can match at all.
// The STAC search parameters (ids, collections, bbox, datetime) are translated into the same form,
// bbox with the internal operator "_bbox" that handles the antimeridian.
import { badRequest } from './errors.js';

export const SUPPORTED_OPERATORS = new Set([
  'and', 'or', 'not', '=', '<>', '<', '<=', '>', '>=', 'like', 'between', 'in', 'isNull',
  'casei', 'accenti', 'a_equals', 'a_contains', 'a_containedBy', 'a_overlaps', '+', '-', '*', '/', '%', 'div', '^', '_bbox'
]);

export function propertyName(name) {
  return name.startsWith('properties.') ? name.substring(11) : name;
}

function toTime(value) {
  const t = Date.parse(value);
  if (Number.isNaN(t)) {
    throw badRequest(`Invalid timestamp: ${value}`);
  }
  return t;
}

/**
 * Normalizes values for comparisons: dates and timestamps to milliseconds.
 */
function norm(v) {
  if (v instanceof Date) {
    return v.getTime();
  }
  if (typeof v === 'bigint') {
    return Number(v);
  }
  return v;
}

function literal(node) {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    if ('timestamp' in node) {
      return toTime(node.timestamp);
    }
    if ('date' in node) {
      return toTime(node.date);
    }
  }
  return node;
}

function isLiteral(node) {
  return node === null || ['string', 'number', 'boolean'].includes(typeof node)
    || (typeof node === 'object' && ('timestamp' in node || 'date' in node));
}

function likeToRegExp(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && i + 1 < pattern.length) {
      re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    else if (c === '%') {
      re += '.*';
    }
    else if (c === '_') {
      re += '.';
    }
    else {
      re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`, 's');
}

const removeAccents = s => s.normalize('NFD').replace(/\p{Mn}/gu, '');

function compare(a, b) {
  if (a === null || a === undefined || b === null || b === undefined || Number.isNaN(a) || Number.isNaN(b)) {
    return null;
  }
  if (typeof a !== typeof b) {
    // Timestamps in the data can be compared with timestamp strings
    if (typeof a === 'number' && typeof b === 'string') {
      b = Date.parse(b);
    }
    else if (typeof a === 'string' && typeof b === 'number') {
      a = Date.parse(a);
    }
    if (typeof a !== typeof b || Number.isNaN(a) || Number.isNaN(b)) {
      return null;
    }
  }
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

function bboxIntersects(item, query) {
  if (!item) {
    return null;
  }
  const [minx, miny, maxx, maxy] = item;
  if (miny > query[3] || maxy < query[1]) {
    return false;
  }
  // Both boxes may cross the antimeridian (xmin > xmax)
  const parts = b => (b[0] <= b[2] ? [[b[0], b[2]]] : [[b[0], 180], [-180, b[2]]]);
  for (const [a0, a1] of parts([minx, 0, maxx])) {
    for (const [b0, b1] of parts([query[0], 0, query[2]])) {
      if (a0 <= b1 && a1 >= b0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Evaluates a CQL2 JSON expression. Returns true, false or null (unknown, e.g. for null values).
 *
 * @param {*} node
 * @param {function(string): *} get - Returns the value of a property
 */
export function evaluate(node, get) {
  if (Array.isArray(node)) {
    return node.map(n => evaluate(n, get));
  }
  if (node === null || typeof node !== 'object') {
    return node;
  }
  if ('property' in node) {
    return norm(get(propertyName(node.property)));
  }
  if (!('op' in node)) {
    return literal(node);
  }
  const args = node.args || [];
  const ev = n => evaluate(n, get);
  switch (node.op) {
    case 'and': {
      let unknown = false;
      for (const a of args) {
        const v = ev(a);
        if (v === false) {
          return false;
        }
        if (v !== true) {
          unknown = true;
        }
      }
      return unknown ? null : true;
    }
    case 'or': {
      let unknown = false;
      for (const a of args) {
        const v = ev(a);
        if (v === true) {
          return true;
        }
        if (v !== false) {
          unknown = true;
        }
      }
      return unknown ? null : false;
    }
    case 'not': {
      const v = ev(args[0]);
      return v === null ? null : !v;
    }
    case '=': case '<>': case '<': case '<=': case '>': case '>=': {
      const c = compare(ev(args[0]), ev(args[1]));
      if (c === null) {
        return null;
      }
      return { '=': c === 0, '<>': c !== 0, '<': c < 0, '<=': c <= 0, '>': c > 0, '>=': c >= 0 }[node.op];
    }
    case 'between': {
      const v = ev(args[0]);
      const lo = compare(v, ev(args[1]));
      const hi = compare(v, ev(args[2]));
      return lo === null || hi === null ? null : lo >= 0 && hi <= 0;
    }
    case 'in': {
      const v = ev(args[0]);
      if (v === null || v === undefined) {
        return null;
      }
      return ev(args[1]).some(x => compare(v, x) === 0);
    }
    case 'like': {
      const v = ev(args[0]);
      const p = ev(args[1]);
      return typeof v !== 'string' || typeof p !== 'string' ? null : likeToRegExp(p).test(v);
    }
    case 'isNull': {
      const v = ev(args[0]);
      return v === null || v === undefined;
    }
    case 'casei': {
      const v = ev(args[0]);
      return typeof v === 'string' ? v.toLowerCase() : v;
    }
    case 'accenti': {
      const v = ev(args[0]);
      return typeof v === 'string' ? removeAccents(v) : v;
    }
    case 'a_equals': case 'a_contains': case 'a_containedBy': case 'a_overlaps': {
      const a = ev(args[0]);
      const b = ev(args[1]);
      if (!Array.isArray(a) || !Array.isArray(b)) {
        return null;
      }
      const has = (list, x) => list.some(y => compare(x, y) === 0);
      switch (node.op) {
        // CQL2 compares the arrays as sets
        case 'a_equals': return a.every(x => has(b, x)) && b.every(x => has(a, x));
        case 'a_contains': return b.every(x => has(a, x));
        case 'a_containedBy': return a.every(x => has(b, x));
        default: return a.some(x => has(b, x));
      }
    }
    case '+': case '-': case '*': case '/': case '%': case 'div': case '^': {
      const a = ev(args[0]);
      const b = ev(args[1]);
      if (typeof a !== 'number' || typeof b !== 'number') {
        return null;
      }
      switch (node.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return a / b;
        case '%': return a % b;
        case 'div': return Math.trunc(a / b);
        default: return a ** b;
      }
    }
    case '_bbox':
      return bboxIntersects(get('bbox'), args);
    default:
      throw badRequest(`The operator ${node.op} is not supported`);
  }
}

export function matches(node, get) {
  return node === null || evaluate(node, get) === true;
}

/**
 * Returns the top-level columns that a filter needs.
 */
export function filterColumns(node, out = new Set()) {
  if (Array.isArray(node)) {
    node.forEach(n => filterColumns(n, out));
  }
  else if (node && typeof node === 'object') {
    if ('property' in node) {
      // Columns with a dot in their name, or nested fields
      const name = propertyName(node.property);
      out.add(name);
      out.add(name.split('.')[0]);
    }
    else if (node.op === '_bbox') {
      out.add('bbox');
    }
    else if (Array.isArray(node.args)) {
      filterColumns(node.args, out);
    }
  }
  return out;
}

const FLIP = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=', '<>': '<>' };

// Comparisons are never true for row groups in which the property has no value
function empty(s) {
  return Boolean(s) && typeof s.rows === 'number' && s.nullCount === s.rows;
}

function propertyStats(node, stats) {
  if (node && typeof node === 'object' && 'property' in node) {
    return stats(propertyName(node.property));
  }
  return undefined;
}

/**
 * Whether a filter can match any row of a row group with the given statistics.
 * Returns false only if no row can match; unknown cases return true.
 *
 * @param {*} node
 * @param {function(string): {min: *, max: *, nullCount?: number, rows: number}|undefined} stats
 */
export function canMatch(node, stats) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    return true;
  }
  const args = node.args || [];
  switch (node.op) {
    case 'and':
      return args.every(a => canMatch(a, stats));
    case 'or':
      return args.some(a => canMatch(a, stats));
    case 'not': {
      const inner = args[0];
      if (inner?.op === 'isNull') {
        const s = propertyStats(inner.args[0], stats);
        return !(s && s.nullCount === s.rows);
      }
      return true;
    }
    case 'isNull': {
      const s = propertyStats(args[0], stats);
      return !(s && s.nullCount === 0);
    }
    case '=': case '<': case '<=': case '>': case '>=': {
      let op = node.op;
      let [a, b] = args;
      if (isLiteral(a) && !isLiteral(b)) {
        [a, b] = [b, a];
        op = FLIP[op];
      }
      const s = propertyStats(a, stats);
      if (empty(s) && isLiteral(b)) {
        return false;
      }
      if (!s || !isLiteral(b) || s.min === undefined || s.max === undefined) {
        return true;
      }
      const v = norm(literal(b));
      const cMin = compare(s.min, v);
      const cMax = compare(s.max, v);
      if (cMin === null || cMax === null) {
        return true;
      }
      switch (op) {
        case '=': return cMin <= 0 && cMax >= 0;
        case '<': return cMin < 0;
        case '<=': return cMin <= 0;
        case '>': return cMax > 0;
        default: return cMax >= 0;
      }
    }
    case 'between': {
      const s = propertyStats(args[0], stats);
      if (empty(s)) {
        return false;
      }
      if (!s || !isLiteral(args[1]) || !isLiteral(args[2]) || s.min === undefined) {
        return true;
      }
      const lo = compare(s.max, norm(literal(args[1])));
      const hi = compare(s.min, norm(literal(args[2])));
      return lo === null || hi === null || (lo >= 0 && hi <= 0);
    }
    case 'in': {
      const s = propertyStats(args[0], stats);
      if (empty(s)) {
        return false;
      }
      if (!s || !Array.isArray(args[1]) || s.min === undefined) {
        return true;
      }
      return args[1].some(x => {
        if (!isLiteral(x)) {
          return true;
        }
        const v = norm(literal(x));
        const cMin = compare(s.min, v);
        const cMax = compare(s.max, v);
        return cMin === null || cMax === null || (cMin <= 0 && cMax >= 0);
      });
    }
    case '_bbox': {
      const [qminx, qminy, qmaxx, qmaxy] = args;
      const ymin = stats('bbox.ymin');
      const ymax = stats('bbox.ymax');
      if (ymin?.min !== undefined && ymax?.max !== undefined && (ymin.min > qmaxy || ymax.max < qminy)) {
        return false;
      }
      const xmin = stats('bbox.xmin');
      const xmax = stats('bbox.xmax');
      if (xmin?.min === undefined || xmax?.max === undefined || qminx > qmaxx) {
        return true;
      }
      // Boxes that cross the antimeridian (xmin > xmax) cover [xmin, 180] and [-180, xmax] (RFC 7946, 5.2),
      // so x can only be checked fully if the row group has no such boxes: known from an earlier scan,
      // or from the statistics (no xmin is larger than any xmax).
      const mayCross = stats('$crossing') ?? (xmin.max > xmax.min);
      const left = xmin.min > qmaxx;
      const right = xmax.max < qminx;
      return mayCross ? !(left && right) : !(left || right);
    }
    default:
      return true;
  }
}
