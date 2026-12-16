// Runs the benchmark scenarios in the page; driven by run.js through Playwright.
let longTaskMs = 0;
try {
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      longTaskMs += entry.duration;
    }
  }).observe({ type: 'longtask', buffered: false });
} catch {
  // Long tasks are not supported in every browser
}

function workerClient(worker) {
  let nextId = 0;
  const pending = new Map();
  worker.onmessage = ({ data }) => {
    const p = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) {
      p.reject(new Error(data.error));
    }
    else {
      p.resolve(data.result);
    }
  };
  return (method, args) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, method, args });
  });
}

let hyparquet = null;
let duckdb = null;
let emulator = null;

async function measure(fn) {
  longTaskMs = 0;
  const t0 = performance.now();
  const result = await fn();
  // Give the long task observer a chance to report
  await new Promise(resolve => setTimeout(resolve, 50));
  return { wallMs: performance.now() - t0 - 50, longTaskMs, ...result };
}

window.bench = {
  async prepare(url, limit) {
    const call = workerClient(new Worker(new URL('./hyparquet.worker.js', import.meta.url), { type: 'module' }));
    return call('prepare', { url, limit });
  },
  async init(lib) {
    return measure(async () => {
      if (lib === 'hyparquet') {
        hyparquet = workerClient(new Worker(new URL('./hyparquet.worker.js', import.meta.url), { type: 'module' }));
        // Round trip so that the worker module is loaded
        await hyparquet('prepare', { url: null }).catch(() => {});
      }
      else if (lib === 'stac-geoparquet') {
        emulator = workerClient(new Worker(new URL('./module.worker.js', import.meta.url), { type: 'module' }));
        await emulator('none', {}).catch(() => {});
      }
      else {
        duckdb = await import('./duckdb.js');
        await duckdb.init({ ranges: lib === 'duckdb-ranges' });
      }
      return {};
    });
  },
  async run(lib, scenario, params) {
    try {
      return await measure(async () => {
        if (lib === 'hyparquet') {
          return hyparquet(scenario, params);
        }
        if (lib === 'stac-geoparquet') {
          return emulator(scenario, params);
        }
        const t0 = performance.now();
        const value = await duckdb.scenarios[scenario](params);
        const items = Array.isArray(value) ? value : null;
        return { ms: performance.now() - t0, count: items ? items.length : undefined, info: items ? undefined : value, sample: items ? items[0] : undefined };
      });
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  }
};
window.benchReady = true;
