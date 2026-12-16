// Collects what a request did: phases with durations and counters (requests, bytes, row groups, rows).
export class Trace {

  constructor(method, url) {
    this.method = method;
    this.url = url;
    this.start = performance.now();
    this.phases = {};
    this.counters = {
      requests: 0,
      bytes: 0,
      rowGroupsTotal: 0,
      rowGroupsPruned: 0,
      rowGroupsRead: 0,
      rowsScanned: 0,
      rowsMatched: 0,
      cacheHits: 0
    };
  }

  count(name, value = 1) {
    this.counters[name] = (this.counters[name] || 0) + value;
  }

  async phase(name, fn) {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      this.phases[name] = (this.phases[name] || 0) + performance.now() - t0;
    }
  }

  finish(status) {
    return {
      method: this.method,
      url: this.url,
      status,
      ms: performance.now() - this.start,
      phases: this.phases,
      counters: this.counters
    };
  }

}

// A trace that records nothing, for internal reads that belong to no request
export const NO_TRACE = {
  count() {},
  phase(name, fn) {
    return fn();
  }
};
