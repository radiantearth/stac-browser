# stac-geoparquet benchmarks

Measures how fast stac-geoparquet files can be read in the browser, for the typical requests of STAC Browser:
opening a file, item pages, single items, searches by bbox, datetime and property, and sorting.

Three variants run the same scenarios in headless browsers:

- `stac-geoparquet`: the emulated STAC API of STAC Browser (`src/stac-geoparquet`), with its traces
- `hyparquet`: direct reads with [hyparquet](https://github.com/hyparam/hyparquet)
- `duckdb`: SQL with [DuckDB-Wasm](https://github.com/duckdb/duckdb-wasm), optionally with [stac-wasm](https://www.npmjs.com/package/stac-wasm) for the conversion to STAC

The datasets are listed in `datasets.js`. The scenario parameters (bbox, time range, IDs) are derived from each file before the runs.

## Run

```bash
cd tests/benchmarks/stac-geoparquet
npm install
node run.js [--datasets=dep,naip] [--libs=stac-geoparquet,hyparquet,duckdb] [--browsers=chromium,firefox] [--scenarios=open,page1Light] [--timeout=180] [--out=dir]
```

The results are written as JSON to `--out`, the environment variable `SGP_BENCH_RESULTS` or `results/` (not versioned).
They contain the machine (CPU, memory, OS), the browser and library versions, the commit, the time and the bytes and requests of each scenario.
The numbers depend on the machine and the network, so compare runs of the same machine only.
