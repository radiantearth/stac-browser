// Collection search (bbox, datetime, free text) over the Collections of a dataset, in memory.
import { badRequest } from './errors.js';
import { bboxRelation } from './geometry.js';
import { parseBbox, parseDatetime, parseLimit, parseToken } from './search.js';

export const DEFAULT_COLLECTION_LIMIT = 100;

export function parseCollectionSearch(params) {
  if (params.filter) {
    throw badRequest('Filters are not supported for collections');
  }
  const q = typeof params.q === 'string' ? params.q.split(',').map(t => t.trim().toLowerCase()).filter(Boolean) : [];
  return {
    limit: parseLimit(params.limit, DEFAULT_COLLECTION_LIMIT),
    offset: parseToken(params.token),
    bbox: parseBbox(params.bbox),
    datetime: parseDatetime(params.datetime),
    q
  };
}

function spatialMatch(collection, bbox) {
  const boxes = collection.extent?.spatial?.bbox;
  if (!Array.isArray(boxes) || !Array.isArray(boxes[0])) {
    return true;
  }
  // The first box is the overall extent
  return bboxRelation(boxes[0], bbox) !== 'none';
}

function temporalMatch(collection, [start, end]) {
  const interval = collection.extent?.temporal?.interval?.[0];
  if (!Array.isArray(interval)) {
    return true;
  }
  const from = interval[0] ? Date.parse(interval[0]) : -Infinity;
  const to = interval[1] ? Date.parse(interval[1]) : Infinity;
  return (end === null || from <= end) && (start === null || to >= start);
}

function textMatch(collection, terms) {
  const text = [collection.id, collection.title, collection.description, ...(Array.isArray(collection.keywords) ? collection.keywords : [])]
    .filter(v => typeof v === 'string')
    .join('\n')
    .toLowerCase();
  // Terms separated by commas are combined with OR
  return terms.some(term => text.includes(term));
}

export function matchesCollection(collection, search) {
  return (!search.bbox || spatialMatch(collection, search.bbox))
    && (!search.datetime || temporalMatch(collection, search.datetime))
    && (search.q.length === 0 || textMatch(collection, search.q));
}
