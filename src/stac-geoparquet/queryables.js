// Queryables and sortables from the Parquet schema and the row group statistics.
import { ITEM_FIELDS } from './convert.js';

const SKIP = new Set(ITEM_FIELDS.filter(f => !['id', 'collection'].includes(f)));

function schemaFor(info) {
  switch (info.kind) {
    case 'string': return { type: 'string' };
    case 'integer': return { type: 'integer' };
    case 'number': return { type: 'number' };
    case 'boolean': return { type: 'boolean' };
    case 'datetime': return { type: 'string', format: 'date-time' };
    case 'date': return { type: 'string', format: 'date' };
    case 'array':
      // Lists of values such as keywords or instruments, but not of numbers (e.g. proj:bbox, proj:transform)
      return info.items?.kind === 'string' ? { type: 'array', items: { type: 'string' } } : null;
    default: return null;
  }
}

function range(file, name) {
  let min, max;
  for (const g of file.groups) {
    const s = g.stats[name];
    if (typeof s?.min !== 'number' || typeof s?.max !== 'number') {
      return null;
    }
    min = min === undefined ? s.min : Math.min(min, s.min);
    max = max === undefined ? s.max : Math.max(max, s.max);
  }
  return min === undefined ? null : { min, max };
}

/**
 * Returns the properties of the queryables (JSON Schema) for the columns of a file.
 */
export function queryableProperties(file) {
  const properties = {};
  for (const [name, info] of file.columns) {
    if (SKIP.has(name)) {
      continue;
    }
    const schema = schemaFor(info);
    if (!schema) {
      continue;
    }
    // Columns without any value according to the statistics (e.g. proj:epsg as null type)
    if (file.groups.length > 0 && file.groups.every(g => g.stats[name]?.nullCount === g.rowEnd - g.rowStart)) {
      continue;
    }
    schema.title = name;
    if (schema.type === 'number' || schema.type === 'integer') {
      const r = range(file, name);
      if (r) {
        // Parquet statistics store 0 as -0 for minimums
        schema.minimum = r.min + 0;
        schema.maximum = r.max + 0;
      }
    }
    properties[name] = schema;
  }
  return properties;
}

/**
 * Columns that can be sorted by: scalar values.
 */
export function sortableProperties(file) {
  const properties = {};
  for (const [name, schema] of Object.entries(queryableProperties(file))) {
    if (schema.type !== 'array') {
      properties[name] = { title: schema.title, type: schema.type, ...(schema.format ? { format: schema.format } : {}) };
    }
  }
  return properties;
}
