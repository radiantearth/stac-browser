// Parses the parameters of item searches (GET and POST) and turns them into one filter expression.
import { parse as parseCql2, validate } from '@moregeo-it/cql2';
import { badRequest } from './errors.js';
import { propertyName } from './filter.js';

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 1000;
export const TOKEN_PREFIX = 'v1.';

function list(value) {
  if (Array.isArray(value)) {
    return value.map(String);
  }
  if (typeof value === 'string' && value.length > 0) {
    return value.split(',').map(s => s.trim()).filter(Boolean);
  }
  return null;
}

export function parseBbox(value) {
  let b = value;
  if (typeof value === 'string') {
    b = value.split(',');
  }
  if (!Array.isArray(b)) {
    return null;
  }
  const nums = b.map(Number);
  if ((nums.length !== 4 && nums.length !== 6) || nums.some(n => !Number.isFinite(n))) {
    throw badRequest('bbox must have 4 or 6 numbers');
  }
  return nums.length === 6 ? [nums[0], nums[1], nums[3], nums[4]] : nums;
}

function parseInstant(value) {
  if (value === '' || value === '..') {
    return null;
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) {
    throw badRequest(`Invalid datetime: ${value}`);
  }
  return t;
}

export function parseDatetime(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  const parts = value.split('/');
  if (parts.length === 1) {
    const t = parseInstant(parts[0]);
    return [t, t];
  }
  if (parts.length === 2) {
    const [start, end] = parts.map(parseInstant);
    if (start === null && end === null) {
      throw badRequest('datetime must not be open at both ends');
    }
    return [start, end];
  }
  throw badRequest(`Invalid datetime: ${value}`);
}

function parseSortby(value) {
  if (Array.isArray(value)) {
    return value.map(s => ({ field: propertyName(String(s.field)), direction: s.direction === 'desc' ? 'desc' : 'asc' }));
  }
  const fields = list(value);
  if (!fields) {
    return [];
  }
  return fields.map(f => {
    const desc = f.startsWith('-');
    const field = f.replace(/^[+-]/, '');
    return { field: propertyName(field), direction: desc ? 'desc' : 'asc' };
  });
}

export function parseLimit(value, defaultLimit = DEFAULT_LIMIT) {
  if (value === undefined || value === null || value === '') {
    return defaultLimit;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw badRequest('limit must be a positive integer');
  }
  return Math.min(n, MAX_LIMIT);
}

export function parseToken(value) {
  if (value === undefined || value === null || value === '') {
    return 0;
  }
  const offset = String(value).startsWith(TOKEN_PREFIX) ? Number(String(value).substring(TOKEN_PREFIX.length)) : NaN;
  if (!Number.isInteger(offset) || offset < 0) {
    throw badRequest('The paging token is invalid or outdated, please start the search again');
  }
  return offset;
}

export function toToken(offset) {
  return TOKEN_PREFIX + offset;
}

/**
 * Normalizes the parameters of a search.
 *
 * @param {object} params - Query parameters (GET) or the request body (POST)
 * @param {object} context
 * @param {object} context.queryables - Properties of the queryables, for validating filters
 * @param {Array<string>} context.conformance - CQL2 conformance classes
 */
export function parseSearch(params, { queryables, conformance }) {
  const search = {
    limit: parseLimit(params.limit),
    offset: parseToken(params.token),
    ids: list(params.ids),
    collections: list(params.collections),
    bbox: parseBbox(params.bbox),
    datetime: parseDatetime(params.datetime),
    sortby: parseSortby(params.sortby),
    filter: null
  };
  if (params.intersects) {
    throw badRequest('intersects is not supported, please use bbox');
  }
  if (params.q) {
    throw badRequest('Free-text search is not supported');
  }
  const raw = params.filter;
  if (raw !== undefined && raw !== null && raw !== '') {
    const lang = params['filter-lang'];
    if (lang && lang !== 'cql2-text' && lang !== 'cql2-json') {
      throw badRequest(`filter-lang ${lang} is not supported`);
    }
    let node;
    try {
      node = parseCql2(lang === 'cql2-json' && typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch (error) {
      throw badRequest(`Invalid filter: ${error.message}`);
    }
    const problems = validate(node, { queryables, conformance });
    if (problems.length > 0) {
      throw badRequest(`Invalid filter: ${problems.map(p => p.message).join('; ')}`);
    }
    search.filter = node.toJSON();
  }
  return search;
}

const prop = name => ({ property: name });
const ts = t => ({ timestamp: new Date(t).toISOString() });
function and(args) {
  if (args.length <= 1) {
    return args[0] ?? null;
  }
  return { op: 'and', args };
}

function datetimeExpression([start, end]) {
  const inInterval = [];
  const overlaps = [];
  if (start !== null) {
    inInterval.push({ op: '>=', args: [prop('datetime'), ts(start)] });
    overlaps.push({ op: '>=', args: [prop('end_datetime'), ts(start)] });
  }
  if (end !== null) {
    inInterval.push({ op: '<=', args: [prop('datetime'), ts(end)] });
    overlaps.push({ op: '<=', args: [prop('start_datetime'), ts(end)] });
  }
  return { op: 'or', args: [and(inInterval), and(overlaps)] };
}

/**
 * Combines the criteria of a search except bbox into one expression, null if there are none.
 * bbox is checked separately, as it needs the geometry (see SearchState).
 *
 * @param {object} search
 * @param {boolean} byCollection - Whether to filter by the collection column
 */
export function toExpression(search, byCollection) {
  const parts = [];
  if (search.ids) {
    parts.push({ op: 'in', args: [prop('id'), search.ids] });
  }
  if (search.collections && byCollection) {
    parts.push({ op: 'in', args: [prop('collection'), search.collections] });
  }
  if (search.datetime) {
    parts.push(datetimeExpression(search.datetime));
  }
  if (search.filter) {
    parts.push(search.filter);
  }
  return and(parts);
}

/**
 * A key that identifies the result of a search independent of paging.
 */
export function searchKey(search, collections) {
  return JSON.stringify({
    ids: search.ids, collections, bbox: search.bbox, datetime: search.datetime, sortby: search.sortby, filter: search.filter
  });
}
