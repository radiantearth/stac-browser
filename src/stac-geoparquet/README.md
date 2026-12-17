# stac-geoparquet

Emulates a STAC API for [stac-geoparquet](https://github.com/radiantearth/stac-geoparquet-spec) in the browser, so that STAC Browser can show and search stac-geoparquet like any STAC API.
The files are read with HTTP range requests through [hyparquet](https://github.com/hyparam/hyparquet) in a Web Worker.

The folder has no dependencies on the rest of STAC Browser (except the axios adapter in `client.js`), so that it can become a package of its own later.

## URLs

The emulated API of a source is available at `<source>/~/`, followed by the paths of the STAC API, e.g. `https://example.com/items.parquet/~/collections/a/items/b`.
The source is a stac-geoparquet file or a STAC Collection with stac-geoparquet assets (media type `application/vnd.apache.parquet` or `application/x-parquet`, role `collection-mirror`).
Whether the source is a Parquet file is detected by its first bytes (`PAR1`), not by its name.

These URLs end up in bookmarks and links, so they must stay stable, also if the emulation is replaced by a direct integration later:

- Only the paths of STAC resources: `/`, `/collections`, `/collections/{id}`, `/collections/{id}/items/{id}`, `/search`, `/queryables`, `/sortables`, `/conformance`.
- IDs are encoded per path segment (`encodeURIComponent`).
- Collection IDs are determined in this order: the source Collection, the Collections in the file metadata (`stac-geoparquet` key: `collections`, or the deprecated `collection`), the values of the `collection` column, the file name without extension.
- Paging tokens are versioned (`v1.<offset>`). Unknown tokens are rejected with HTTP 400.
- The source URL can't have a query string, as it couldn't be told apart from the API parameters.

## Files

- `url.js`, `assets.js`: recognize virtual URLs and stac-geoparquet assets. Without dependencies, they are part of the main bundle.
- `client.js`: page side, starts the worker on first use, axios adapter.
- `worker.js`, `rpc.js`: the worker and the RPC between page and worker. The worker asks the page for the URL and headers of each data request (`prepareRequest`), so that authentication works like for other requests.
- `api.js`: routes the requests, builds the responses and links.
- `dataset.js`: a source with its files and Collections.
- `parquet.js`: Parquet access (metadata, statistics, rows, columns), byte ranges with an LRU cache.
- `persistent.js`: footers and small files across page loads (Cache API).
- `collections.js`: collection search.
- `search.js`: parses search parameters (GET and POST) into one CQL2 JSON expression.
- `filter.js`: evaluates expressions on rows and checks them against row group statistics.
- `geometry.js`: intersection of geometries and bboxes with the search box.
- `query.js`: executes searches: pruning, scanning, sorting, paging.
- `convert.js`, `wkb.js`: rows to STAC Items.
- `queryables.js`: queryables and sortables from the schema and the statistics.
- `trace.js`: what each request did (phases, requests, bytes, row groups, rows).

## Files with Collections and Catalogs

Files with Collections and Catalogs as proposed in [stac-geoparquet-spec#52](https://github.com/radiantearth/stac-geoparquet-spec/pull/52) (state of 2026-12-16) are recognized by their `content` column.
Their Collections are served at `/collections` (with collection search: `bbox`, `datetime`, `q`), the rows are read completely and kept in memory.

- A Collection is the JSON in `content` with the other columns on top. `geometry`, `bbox`, `start_datetime` and `end_datetime` duplicate the extent and are ignored.
- The `items` link of a Collection is kept. Without it, the items of its `collection-mirror` assets are served below the Collection (`/collections/{id}/items`), with queryables and sortables.
- Catalogs are linked from the landing page only if they have a `self` link, as the proposal defines no other location for them.
- Relative hrefs are resolved against the `self` link of the row as in STAC, otherwise against the file.

## Behaviour

- Items are returned in the order of the file, unless `sortby` is given.
- Files up to `wholeFileBytes` (10 MB) are read at once. Larger files are read in ranges.
  Ranges that are requested at the same time and are at most `coalesceGap` (512 KB) apart are fetched with one request.
- Item lists of large files contain partial items (`partialColumns`: id, collection, bbox, datetimes, title; the geometry is the bbox).
  The response header `x-stac-geoparquet-partial` tells STAC Browser to load the full item when it's shown.
- Full items of large files are loaded from their `self` link (`hydrateItems`) if possible, which is far less data than reading the row from files without page index.
  Otherwise, or if the item can't be loaded (CORS, errors, other ID), the row is read.
- Footers of large files and complete small files are kept across page loads in the Cache API (`persistentEntries`, 30 entries).
  They are used as long as size and ETag or Last-Modified of the file are the same (one HEAD request), and not at all without these headers.
  Files that are read with credentials or whose server forbids caching (`Cache-Control: no-store` or `private`) are not kept.
- Datasets, searches and read ranges in memory are only reused with the same credentials.
- Row groups are skipped with their statistics (min/max), also for sorting by one property.
- Requests that would read more than `maxBytesPerRequest` (200 MB) are rejected with HTTP 422.
  The compressed size of the columns is checked before reading them, so sorted and other requests that need all row groups are rejected right away.
- Identical requests at the same time continue the same search one after another.
- Texts for users that the API generates (description of the landing page, link titles, the 422 message) are translated by the page with the messages of STAC Browser.
  The contents of the file are returned as they are, Collections created from the file have an empty description.
- Requests can be aborted (STAC Browser does that when the user navigates away while a page loads).
  They stop between their steps, reads that other requests may share keep running.

## Search

- Parameters: `ids`, `collections`, `bbox`, `datetime`, `filter` (CQL2 text and JSON, parsed and validated with [@moregeo-it/cql2](https://github.com/moregeo-it/cql2-js)), `sortby`, `limit`, `token`.
- Not supported: `intersects` and free-text search (`q`), both are rejected with HTTP 400.
- CQL2: basic CQL2, advanced comparison operators, case- and accent-insensitive comparison, array functions and arithmetic. No spatial or temporal functions yet.
- `bbox` is intersected with the geometry of the items, as the STAC spec requires.
  The bbox of the items is checked first: items outside are skipped, items within match.
  Only for items whose bbox overlaps the edge of the search box, the geometry is read and checked,
  and only for as many items as the page still needs.
- Boxes that cross the antimeridian (xmin > xmax, RFC 7946, section 5.2) are supported, for the search and for the items.
  Such boxes make it impossible to skip row groups by their x statistics (see also the "covering" section of GeoParquet 1.1).
  Row groups are therefore only skipped in x if they can't contain such boxes: if no xmin is larger than any xmax,
  or if the row group was scanned before and had none.

## Tracing

Each response carries a trace. With `localStorage.stacGeoParquetTrace = '1'`, the page logs them to the console and keeps the last 200 in `window.__stacGeoParquetTraces`.
