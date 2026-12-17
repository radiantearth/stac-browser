// Executes searches on a dataset: prunes row groups with statistics, scans the needed columns, pages through the matches.
import { ApiError } from './errors.js';
import { canMatch, evaluate, filterColumns } from './filter.js';
import { toBbox, toJson } from './convert.js';
import { bboxRelation, crossesAntimeridian, geometryIntersectsBox } from './geometry.js';

/**
 * Small LRU map.
 */
export class LruMap extends Map {

  constructor(max) {
    super();
    this.max = max;
  }

  get(key) {
    const value = super.get(key);
    if (value !== undefined) {
      super.delete(key);
      super.set(key, value);
    }
    return value;
  }

  set(key, value) {
    super.delete(key);
    super.set(key, value);
    while (this.size > this.max) {
      this.delete(this.keys().next().value);
    }
    return this;
  }

}

// Whether row groups have bboxes across the antimeridian, known after they were scanned once
const crossingGroups = new WeakMap();

function getter(row) {
  return name => {
    if (name === 'bbox') {
      return toBbox(row.bbox);
    }
    if (name in row) {
      // Also columns with a dot in their name
      return row[name];
    }
    const dot = name.indexOf('.');
    if (dot > 0) {
      // Nested fields, e.g. bbox.xmin
      let value = row[name.substring(0, dot)];
      for (const part of name.substring(dot + 1).split('.')) {
        value = value && typeof value === 'object' ? value[part] : undefined;
      }
      return value;
    }
    return row[name];
  };
}

function compareValues(a, b) {
  if (a === b) {
    return 0;
  }
  if (a === null || a === undefined) {
    return 1;
  }
  if (b === null || b === undefined) {
    return -1;
  }
  return a < b ? -1 : 1;
}

async function inParallel(list, concurrency, fn) {
  let next = 0;
  const run = async () => {
    while (next < list.length) {
      // Each runner works sequentially, the runners in parallel
      // eslint-disable-next-line no-await-in-loop
      await fn(list[next++]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, run));
}

// Requests are cancelled between the steps, reads that other requests may share keep running
export function checkAborted(trace) {
  if (trace.signal?.aborted) {
    throw new ApiError(499, 'Aborted', 'The request was aborted');
  }
}

export function tooExpensive(limits) {
  const mb = Math.round(limits.maxBytesPerRequest / 1024 / 1024);
  return new ApiError(
    422, 'QueryTooExpensive',
    `This request would need to read more than ${mb} MB, please narrow it down (e.g. with a smaller area or time range)`,
    ['stacGeoParquet.errors.tooExpensive', { mb }]
  );
}

function guard(trace, limits) {
  checkAborted(trace);
  if (trace.counters && trace.counters.bytes > limits.maxBytesPerRequest) {
    throw tooExpensive(limits);
  }
}

// Rejects reads before they start if they would exceed the limit, estimated with the compressed column sizes
function expectBytes(trace, limits, file, groups, columns) {
  checkAborted(trace);
  if (file.whole) {
    return;
  }
  let bytes = 0;
  for (const g of groups) {
    for (const name of columns) {
      bytes += g.sizes[name] || 0;
    }
  }
  if ((trace.counters?.bytes || 0) + bytes > limits.maxBytesPerRequest) {
    throw tooExpensive(limits);
  }
}

/**
 * The state of a search across requests (pages): the matches found so far and where the scan continues.
 */
export class SearchState {

  /**
   * @param {Dataset} dataset
   * @param {object|null} expression - CQL2 JSON for all criteria except bbox
   * @param {Array<{field: string, direction: string}>} sortby
   * @param {Array<number>|null} bbox - Items must intersect it with their geometry
   */
  constructor(dataset, expression, sortby, bbox = null) {
    this.dataset = dataset;
    this.expression = expression;
    this.sortby = sortby;
    this.bbox = bbox;
    this.filtered = Boolean(expression || bbox);
    this.columns = expression ? [...filterColumns(expression)] : [];
    if (bbox) {
      this.columns.push('bbox');
    }
    // Only for skipping row groups, the rows are checked with the geometry
    const bboxExpression = bbox ? { op: '_bbox', args: bbox } : null;
    this.pruning = expression && bboxExpression ? { op: 'and', args: [expression, bboxExpression] } : (expression || bboxExpression);
    this.matches = [];
    // Scanned row groups whose candidates are not resolved completely yet, in file order
    this.queue = [];
    this.fileIndex = 0;
    this.groupIndex = 0;
    this.done = false;
    this.total = undefined;
    this.pending = Promise.resolve();
  }

  /**
   * Makes sure that the matches up to `count` are known (or all if the search is sorted).
   * Concurrent requests for the same search run one after another, as they continue the same scan.
   */
  ensure(count, trace, limits) {
    const run = this.pending.then(() => this.ensureNow(count, trace, limits));
    this.pending = run.catch(() => {});
    return run;
  }

  async ensureNow(count, trace, limits) {
    if (this.sortby.length > 0) {
      if (!this.kept || (!this.done && count > this.kept)) {
        await this.sortAll(trace, limits, Math.max(1000, count * 2));
      }
      return;
    }
    if (!this.filtered) {
      await this.ensureUnfiltered(count, trace);
      return;
    }
    // Row groups are scanned one after another until there are enough matches.
    // Their candidates are resolved (geometries checked) only as far as needed.
    while (!this.done && this.matches.length < count) {
      checkAborted(trace);
      if (this.queue.length > 0) {
        // eslint-disable-next-line no-await-in-loop
        await this.resolveQueued(count - this.matches.length, trace, limits);
      }
      else {
        // eslint-disable-next-line no-await-in-loop
        await this.scanNextGroup(trace, limits);
      }
    }
  }

  async ensureUnfiltered(count, trace) {
    // Without a filter, the matches are the rows in file order
    while (!this.done && this.matches.length < count) {
      if (this.fileIndex >= this.dataset.files.length) {
        this.done = true;
        break;
      }
      // Files are opened only when the pages reach them
      // eslint-disable-next-line no-await-in-loop
      const file = await this.dataset.file(this.fileIndex, trace);
      const start = this.matches.length;
      const offset = this.fileOffset ?? 0;
      const end = Math.min(file.numRows, count - start + offset);
      for (let row = offset; row < end; row++) {
        this.matches.push([this.fileIndex, row]);
      }
      if (end >= file.numRows) {
        this.fileIndex++;
        this.fileOffset = 0;
      }
      else {
        this.fileOffset = end;
      }
    }
    if (this.fileIndex >= this.dataset.files.length) {
      this.done = true;
    }
    if (this.done) {
      this.total = this.matches.length;
    }
    else if (this.dataset.files.length === 1) {
      this.total = this.dataset.files[0].numRows;
    }
  }

  candidateGroups(file, trace) {
    const groups = [];
    for (const g of file.groups) {
      const rows = g.rowEnd - g.rowStart;
      const stats = name => {
        if (name === '$crossing') {
          // Whether the row group has bboxes across the antimeridian, known after it was scanned once
          return crossingGroups.get(g);
        }
        const s = g.stats[name];
        if (s) {
          return { ...s, rows };
        }
        // Columns that the file doesn't have contain no values
        return file.hasColumn(name) || file.hasColumn(name.split('.')[0]) ? undefined : { nullCount: rows, rows };
      };
      if (canMatch(this.pruning, stats)) {
        groups.push(g);
      }
      else {
        trace.count('rowGroupsPruned');
      }
    }
    trace.count('rowGroupsTotal', file.groups.length);
    return groups;
  }

  async scanNextGroup(trace, limits) {
    if (this.fileIndex >= this.dataset.files.length) {
      this.done = true;
      this.total = this.matches.length;
      return;
    }
    const file = await this.dataset.file(this.fileIndex, trace);
    if (!this.candidates) {
      this.candidates = this.candidateGroups(file, trace);
    }
    if (this.groupIndex >= this.candidates.length) {
      this.fileIndex++;
      this.groupIndex = 0;
      this.candidates = null;
      return;
    }
    // A batch of row groups is scanned in parallel, their candidates are queued in file order
    const batch = this.candidates.slice(this.groupIndex, this.groupIndex + limits.parallelReads);
    expectBytes(trace, limits, file, batch, this.columns);
    const fileIndex = this.fileIndex;
    const results = await Promise.all(batch.map(g => this.groupCandidates(file, g, trace, limits)));
    // Only advanced after the batch was read, so that a failed or aborted read doesn't lose row groups
    this.groupIndex += batch.length;
    results.forEach(({ candidates }, i) => {
      if (candidates.length > 0) {
        this.queue.push({ fileIndex, file, g: batch[i], candidates, pos: 0 });
      }
    });
  }

  /**
   * Resolves the next candidates of the first queued row group, about as many as still needed.
   */
  async resolveQueued(needed, trace, limits) {
    const entry = this.queue[0];
    const chunk = entry.candidates.slice(entry.pos, entry.pos + Math.max(needed, 1));
    const matched = await this.resolve(entry.file, entry.g, chunk, trace, limits);
    // Only advanced after the chunk was resolved, so that a failed read doesn't lose candidates
    entry.pos += chunk.length;
    if (entry.pos >= entry.candidates.length) {
      this.queue.shift();
    }
    for (const c of chunk) {
      if (matched.has(c.i)) {
        const position = [entry.fileIndex, entry.g.rowStart + c.i];
        this.matches.push(position);
        if (c.id !== undefined && this.dataset.collections.size === 1) {
          this.dataset.idIndex.set(String(c.id), position);
        }
      }
    }
    guard(trace, limits);
  }

  /**
   * Reads the filter columns of a row group and returns the rows that may match, in order:
   * relation 'within' matches, 'partial' needs the geometry to be checked.
   */
  async groupCandidates(file, g, trace, limits, extraColumns = []) {
    checkAborted(trace);
    const columns = [...new Set([...this.columns, ...extraColumns])];
    const rows = await file.readRows(g.rowStart, g.rowEnd, columns, trace);
    trace.count('rowsScanned', rows.length);
    if (this.bbox && file.hasColumn('bbox')) {
      crossingGroups.set(g, rows.some(row => crossesAntimeridian(toBbox(row.bbox))));
    }
    const candidates = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (this.expression && evaluate(this.expression, getter(row)) !== true) {
        continue;
      }
      const relation = this.bbox ? bboxRelation(toBbox(row.bbox), this.bbox) : 'within';
      if (relation !== 'none') {
        candidates.push({ i, relation, id: row.id });
      }
    }
    guard(trace, limits);
    return { rows, candidates };
  }

  /**
   * Returns the indices (within the row group) of the candidates that match:
   * candidates that overlap the edge of the search box are checked with their geometry.
   */
  async resolve(file, g, candidates, trace, limits) {
    const matched = new Set(candidates.filter(c => c.relation === 'within').map(c => c.i));
    const pending = candidates.filter(c => c.relation === 'partial').map(c => c.i);
    if (pending.length === 0) {
      return matched;
    }
    // With offset index, consecutive rows are read together, so that only the pages with these rows are needed.
    // Without, every read decodes the whole column chunk, so all rows are read at once.
    const byPage = g.offsetIndex?.has('geometry');
    const runs = [];
    for (const i of pending) {
      const last = runs[runs.length - 1];
      if (last && (!byPage || i === last[1] + 1)) {
        last[1] = i;
      }
      else {
        runs.push([i, i]);
      }
    }
    if (!byPage) {
      expectBytes(trace, limits, file, [g], ['geometry']);
    }
    trace.count('geometriesChecked', pending.length);
    await Promise.all(runs.map(async ([from, to]) => {
      const rows = await file.readRows(g.rowStart + from, g.rowStart + to + 1, ['geometry'], trace);
      rows.forEach((row, k) => {
        const geometry = toJson(row?.geometry, 'geometry');
        if (geometry && geometryIntersectsBox(geometry, this.bbox)) {
          matched.add(from + k);
        }
      });
    }));
    return matched;
  }

  /**
   * Scans a row group completely and calls onMatch for all matching rows in order.
   */
  async scanGroup(file, g, onMatch, trace, limits, extraColumns = []) {
    const { rows, candidates } = await this.groupCandidates(file, g, trace, limits, extraColumns);
    const matched = await this.resolve(file, g, candidates, trace, limits);
    for (const c of candidates) {
      if (matched.has(c.i)) {
        trace.count('rowsMatched');
        onMatch(rows[c.i], g.rowStart + c.i);
      }
    }
    guard(trace, limits);
  }

  /**
   * Sorts all matches and keeps the first `keep` of them.
   */
  async sortAll(trace, limits, keep = 1000) {
    const fields = this.sortby.map(s => s.field);
    const sortValue = v => {
      if (v instanceof Date) {
        return v.getTime();
      }
      return typeof v === 'bigint' ? Number(v) : v;
    };
    const cmp = (a, b) => {
      for (let i = 0; i < fields.length; i++) {
        const c = compareValues(a[0][i], b[0][i]);
        if (c !== 0) {
          // Nulls stay last in both directions
          const aNull = a[0][i] === null || a[0][i] === undefined;
          const bNull = b[0][i] === null || b[0][i] === undefined;
          if (aNull || bNull || this.sortby[i].direction !== 'desc') {
            return c;
          }
          return -c;
        }
      }
      return a[1] - b[1] || a[2] - b[2];
    };
    let top = [];
    let total = 0;
    const add = entry => {
      total++;
      top.push(entry);
      if (top.length >= keep * 2) {
        top.sort(cmp);
        top.length = keep;
      }
    };
    const simple = !this.filtered && fields.length === 1;
    const desc = this.sortby[0].direction === 'desc';
    // The worst value that is still in the top, once the top is full
    const kth = () => {
      if (top.length < keep) {
        return undefined;
      }
      top.sort(cmp);
      top.length = keep;
      return top[keep - 1][0][0];
    };
    // Files one after another, row groups in parallel
    for (let f = 0; f < this.dataset.files.length; f++) {
      // eslint-disable-next-line no-await-in-loop
      const file = await this.dataset.file(f, trace);
      let groups = this.filtered ? this.candidateGroups(file, trace) : file.groups;
      if (simple) {
        // Best row groups first, so that the others can be skipped with their statistics
        const bound = g => (desc ? g.stats[fields[0]]?.max : g.stats[fields[0]]?.min);
        groups = [...groups].sort((a, b) => {
          const x = bound(a);
          const y = bound(b);
          if (x === undefined || y === undefined) {
            return (x === undefined ? -1 : 0) - (y === undefined ? -1 : 0);
          }
          return desc ? y - x : x - y;
        });
        for (let i = 0; i < groups.length; i += limits.parallelReads) {
          const worst = kth();
          const batch = groups.slice(i, i + limits.parallelReads).filter(g => {
            const b = bound(g);
            const skip = worst !== undefined && worst !== null && b !== undefined && (desc ? b < worst : b > worst);
            if (skip) {
              trace.count('rowGroupsPruned');
            }
            return !skip;
          });
          expectBytes(trace, limits, file, batch, [fields[0]]);
          // Batches one after another, so that the next batch can be pruned with the top so far
          // eslint-disable-next-line no-await-in-loop
          await Promise.all(batch.map(async g => {
            // Only the sort column is needed, read it with timestamps as numbers
            const values = await file.readColumn(fields[0], g.rowStart, g.rowEnd, trace);
            trace.count('rowsScanned', values.length);
            values.forEach((v, j) => add([[sortValue(v)], f, g.rowStart + j]));
          }));
          guard(trace, limits);
        }
        total = this.dataset.files.length === 1 ? file.numRows : undefined;
      }
      else {
        // All row groups are needed, so the request can be rejected right away
        expectBytes(trace, limits, file, groups, [...new Set([...this.columns, ...fields])]);
        // eslint-disable-next-line no-await-in-loop
        await inParallel(groups, limits.parallelReads, g => this.scanGroup(file, g, (row, index) => add([fields.map(name => sortValue(row[name])), f, index]), trace, limits, fields));
      }
    }
    top.sort(cmp);
    top.length = Math.min(top.length, keep);
    this.matches = top.map(([, f, index]) => [f, index]);
    this.total = total;
    // Paging beyond the kept matches needs another pass
    this.done = total <= keep;
    this.kept = keep;
  }

}

/**
 * Reads the rows of the given positions, in the order of the positions.
 * The rows are read in file order, rows of the same row group together if the columns have no offset index
 * (each read would decode the whole column chunks).
 *
 * @param {Dataset} dataset
 * @param {Array<[number, number]>} positions - [file index, row index]
 * @param {Array<string>|undefined} columns
 * @param {object} trace
 * @param {object|null} [limits] - Requests that would read more than maxBytesPerRequest are rejected
 */
export async function readPositions(dataset, positions, columns, trace, limits = null) {
  const result = new Array(positions.length);
  const files = new Map();
  for (const [f] of positions) {
    if (!files.has(f)) {
      // eslint-disable-next-line no-await-in-loop
      files.set(f, await dataset.file(f, trace));
    }
  }
  const order = positions.map((p, i) => i).sort((a, b) => positions[a][0] - positions[b][0] || positions[a][1] - positions[b][1]);
  const runs = [];
  let bytes = 0;
  for (const i of order) {
    const [f, row] = positions[i];
    const file = files.get(f);
    const g = file.groups.find(group => row >= group.rowStart && row < group.rowEnd);
    const names = columns ? columns.filter(c => file.hasColumn(c)) : [...file.columns.keys()];
    const byPage = names.every(c => g.offsetIndex.has(c));
    const last = runs[runs.length - 1];
    if (last && last.f === f && last.g === g && (!byPage || row <= last.end)) {
      last.end = Math.max(last.end, row + 1);
      last.rows.push([i, row]);
      continue;
    }
    if (!file.whole && !byPage) {
      bytes += names.reduce((sum, c) => sum + (g.sizes[c] || 0), 0);
    }
    runs.push({ f, g, start: row, end: row + 1, rows: [[i, row]] });
  }
  if (limits && (trace.counters?.bytes || 0) + bytes > limits.maxBytesPerRequest) {
    throw tooExpensive(limits);
  }
  const indexable = dataset.collections.size === 1;
  await Promise.all(runs.map(async run => {
    const file = files.get(run.f);
    const rows = await file.readRows(run.start, run.end, columns, trace);
    for (const [i, row] of run.rows) {
      result[i] = rows[row - run.start];
    }
    if (indexable) {
      rows.forEach((r, k) => {
        if (r?.id !== undefined) {
          dataset.idIndex.set(String(r.id), [run.f, run.start + k]);
        }
      });
    }
  }));
  if (limits) {
    guard(trace, limits);
  }
  return result;
}
