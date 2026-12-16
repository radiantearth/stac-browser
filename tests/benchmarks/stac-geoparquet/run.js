// Benchmark runner: node run.js [--datasets=a,b] [--libs=hyparquet,duckdb] [--browsers=chromium,firefox] [--scenarios=a,b] [--out=dir] [--timeout=180]
import { createServer } from 'vite';
import { chromium, firefox } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import allDatasets from './datasets.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const list = (key, all) => (args[key] ? args[key].split(',') : all);

const SCENARIOS = ['open', 'page1Light', 'page5Light', 'page1LightGeom', 'page1Full', 'page1FullStacWasm', 'itemByRow', 'itemById', 'searchBbox', 'searchDatetime', 'searchCloud', 'sortDatetimeDesc'];
const ONLY = { page1FullStacWasm: ['duckdb'] };
const datasets = allDatasets.filter(d => list('datasets', allDatasets.map(d => d.id)).includes(d.id));
// stac-geoparquet = the emulated STAC API of STAC Browser (src/stac-geoparquet)
const libs = list('libs', ['stac-geoparquet', 'hyparquet', 'duckdb']);
const browsers = list('browsers', ['chromium']);
const scenarios = list('scenarios', SCENARIOS);
const timeoutMs = Number(args.timeout || 180) * 1000;
const limit = 12;
const outDir = path.resolve(args.out || process.env.SGP_BENCH_RESULTS || path.join(dir, 'results'));

function versions() {
  const pkg = name => JSON.parse(readFileSync(path.join(dir, 'node_modules', name, 'package.json'), 'utf8')).version;
  return { hyparquet: pkg('hyparquet'), 'hyparquet-compressors': pkg('hyparquet-compressors'), '@duckdb/duckdb-wasm': pkg('@duckdb/duckdb-wasm'), 'stac-wasm': pkg('stac-wasm') };
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout after ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(timer));
}

const server = await createServer({
  root: dir,
  configFile: false,
  logLevel: 'warn',
  server: { port: 5199, strictPort: true, fs: { allow: [path.resolve(dir, '../../..')] } },
  optimizeDeps: { exclude: ['@duckdb/duckdb-wasm', 'stac-wasm'] }
});
await server.listen();
const base = 'http://localhost:5199/index.html';

const results = [];
const params = {};
const browserInfo = {};
try {
  for (const browserName of browsers) {
    const browser = await (browserName === 'firefox' ? firefox : chromium).launch({ headless: true });
    browserInfo[browserName] = browser.version();
    try {
      for (const dataset of datasets) {
        if (!params[dataset.id]) {
          const page = await browser.newPage();
          await page.goto(base);
          await page.waitForFunction(() => window.benchReady);
          try {
            params[dataset.id] = await withTimeout(page.evaluate(([url, limit]) => window.bench.prepare(url, limit), [dataset.url, limit]), timeoutMs);
          } catch (error) {
            console.error(`${dataset.id}: prepare failed: ${error.message}`);
            await page.close();
            continue;
          }
          await page.close();
        }
        const p = { ...params[dataset.id], url: dataset.url };
        for (const lib of libs) {
          const context = await browser.newContext();
          const page = await context.newPage();
          const net = { requests: 0, bytes: 0, hosts: {} };
          context.on('requestfinished', async request => {
            const url = new URL(request.url());
            if (url.hostname === 'localhost') {
              return;
            }
            const sizes = await request.sizes().catch(() => null);
            const bytes = sizes ? Math.max(0, sizes.responseBodySize) : 0;
            net.requests++;
            net.bytes += bytes;
            net.hosts[url.hostname] = (net.hosts[url.hostname] || 0) + bytes;
          });
          await page.goto(base);
          await page.waitForFunction(() => window.benchReady);
          const record = (scenario, r) => {
            const row = { browser: browserName, lib, dataset: dataset.id, scenario, ...r, netRequests: net.requests, netBytes: net.bytes, netHosts: { ...net.hosts } };
            if (!scenario.startsWith('page1Full')) {
              delete row.sample;
            }
            results.push(row);
            const err = r.error ? ` ERROR ${r.error.split('\n')[0]}` : '';
            console.log(`${browserName} ${lib} ${dataset.id} ${scenario}: ${Math.round(r.wallMs ?? 0)} ms, ${net.requests} req, ${(net.bytes / 1e6).toFixed(2)} MB, long tasks ${Math.round(r.longTaskMs ?? 0)} ms${err}`);
          };
          const reset = () => { net.requests = 0; net.bytes = 0; net.hosts = {}; };
          try {
            reset();
            record('init', await withTimeout(page.evaluate(lib => window.bench.init(lib), lib), timeoutMs));
            for (const scenario of scenarios) {
              if (ONLY[scenario] && !ONLY[scenario].includes(lib)) {
                continue;
              }
              reset();
              try {
                const r = await withTimeout(page.evaluate(([lib, scenario, p]) => window.bench.run(lib, scenario, p), [lib, scenario, p]), timeoutMs);
                if (r.error === 'Not applicable') {
                  continue;
                }
                // Let pending requestfinished events arrive
                await new Promise(resolve => setTimeout(resolve, 200));
                record(scenario, r);
              } catch (error) {
                record(scenario, { error: error.message });
                if (error.message.startsWith('timeout')) {
                  break;
                }
              }
            }
          } catch (error) {
            record('init', { error: error.message });
          }
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}

let commit = null;
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: dir }).toString().trim();
} catch {
  // not a git checkout
}
const meta = {
  date: new Date().toISOString(),
  host: os.hostname(),
  platform: `${os.platform()} ${os.release()}`,
  cpu: os.cpus()[0]?.model,
  cores: os.cpus().length,
  memoryGB: Math.round(os.totalmem() / 1e9),
  node: process.version,
  browsers: browserInfo,
  versions: versions(),
  commit,
  limit,
  timeoutSeconds: timeoutMs / 1000
};
mkdirSync(outDir, { recursive: true });
const file = path.join(outDir, `${meta.date.replace(/[:.]/g, '-')}-${meta.host}.json`);
writeFileSync(file, JSON.stringify({ meta, datasets, params, results }, null, 1));
console.log(`Results written to ${file}`);
