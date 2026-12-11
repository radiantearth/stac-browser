# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Support for an additional language: Dutch
- File viewers: A new pluggable interface (`ViewerPlugin`) to show the content of assets and links in a dialog, configurable via `viewers.config.js`, see the [file viewer docs](docs/file-viewers.md). Ships with:
  - Table viewer for CSV/TSV and Excel (XLSX)
  - Structured viewer for JSON and XML
  - Text viewer for Markdown and plain text
  - Image viewer
  - Archive viewer for ZIP archives, which lists the contained files and allows to download them individually or bundled as a new archive
- Map styles for Mapbox/MapLibre GL style assets (`application/vnd.mapbox.style+json`):
  - Styles are applied to the PMTiles and TileJSON links and GeoJSON assets on the map that they reference
  - Style assets can be shown on the map to switch the data that they reference to that style, the layer switcher names the style
  - Option `styleWebfonts` to load the web fonts that labels in styles use
- Asset action `SuperSplat` to open 3D Gaussian splats in SuperSplat, enabled by default
- Optional asset action `Placemark` to open GeoJSON, FlatGeobuf, KML, GPX and TopoJSON files in Placemark
- Asset actions `SuperSplat` (3D Gaussian Splats), `Kepler` (CSV, GeoJSON, GeoParquet, Arrow, FlatGeobuf) and `Placemark` (GeoJSON, CSV, FlatGeobuf, KML, GPX, TopoJSON), enabled by default
- Asset action `ParquetTable` (Source Cooperative's Parquet table viewer, reads by range requests), enabled by default
- Optional asset actions `CogViewer` and `ZarrViewer` (Source Cooperative viewers); `ZarrViewer` also opens Icechunk repositories (`.icechunk`)
- `SuperSplat` opens every format SuperSplat imports: also `.lcc`, `.lcc2`, `.gsaf` and `.compressed.ply`, and `.ply`, `meta.json` and `lod-meta.json` when the media type or a role says splat or Gaussian

### Changed

- Languages:
  - Data in several languages is shown in the first browser language that it supports, e.g. in English for a browser set to German and English if there's no German version, unless a language is chosen in the language chooser
  - The language chooser shows both languages if the data is available in several languages and shown in a different language than the user interface, e.g. "English + Nederlands"
- Buttons for files:
  - Assets only get a "Download" button if the file is actually downloaded (on the same server as STAC Browser, not viewable in browsers or with headers), files that a viewer can show get its button, other files an "Open in new tab" button instead of "Open" or "Download"
  - SVG files from other servers open in a new tab instead of being downloaded
- Thumbnails:
  - A click on a thumbnail in the thumbnails tab shows it in the image viewer instead of opening or downloading it
  - The "Shown" badge of assets only refers to the map, not to the thumbnails
- Login form:
  - It's a dialog like the others with a gray cancel button and can also be closed with the X, Escape or a click outside of it
  - Closing it with entered values through Escape or a click outside asks to confirm with the buttons "Leave" and "Stay"
- Leaving the editor with unsaved changes asks to confirm with the buttons "Leave" and "Stay" instead of "Leave page" and "Cancel"
- Graphics (role `graphic`) can't be shown on the map
- Short, readable names for more file formats, e.g. Office and OpenDocument files, TSV, Mapbox styles, SLD, Icechunk, HDF, TAR archives and 3D models
- Links in descriptions open in a new tab, except links within the page
- Notices and error messages appear right away instead of fading in
- The CommonMark library is only included once, which reduces the initial download by about 33 KiB (gzip)
- `getMapSourceOptions` receives tile URL templates without the configured query parameters, which are added to each tile URL instead
- Updated dependencies and translations
- Asset action `F3D` doesn't offer glTF files anymore, as it can't load their separate `.bin` files, and opens STL files
- Asset action `ThreePipe` opens DRC, 3DM and 3MF files, and files whose URL has no file extension
- `Cesium` asset and link actions open the tileset without world terrain, so tilesets aren't hidden under the terrain, and frame it once loaded
- Actions whose viewer downloads the whole file (`GeoJsonIo`, `Kepler`, `Placemark`, `F3D`, `ThreePipe`) are hidden when the asset's `file:size` is above 50 MB
- `Cesium` asset action loads the tileset without world terrain (non-ellipsoidal tilesets sank under it) and waits for the camera to frame it
- `F3D` no longer offers glTF (`.gltf`, `model/gltf+json`), as it fetches the single file and misses separate `.bin` buffers; adds `stl`
- `ThreePipe` tells the viewer the format (`ext`) when the href has no extension; adds `drc`, `3dm` and `3mf`
- `Potree` no longer matches `metadata.json`, which many unrelated sidecar files are called

### Removed

- Removed `showThumbnailsAsAssets` config option, thumbnails are always shown in the list of assets and get a "Show on map" button instead of "Show thumbnail"
- Removed the fullscreen mode of the thumbnails tab, the dialog of the image viewer can be shown in fullscreen mode instead
- `Felt` asset and link actions, Felt doesn't accept file URLs anymore

### Fixed

- Downloads:
  - A request body (e.g. `POST`) is sent as JSON instead of `[object Object]`
  - Failures show the error message of the server instead of a network error
  - With custom headers, header credentials or a request method other than `GET`, the media type of the asset and the preferred languages aren't sent as headers anymore
- Filtered or paged items of a Collection:
  - A loading indicator is shown while they are loaded
  - Items without `self` link get URLs below the Collection instead of the root of the server
- Languages:
  - Catalogs that are available in several languages open in the language of the user interface also after selecting them on the start page or switching from another catalog
  - A stored language that is only available for the data is restored when STAC Browser is opened again
- Layout:
  - Descenders of page, asset and provider titles are not cut off anymore
  - Long words and wide images in descriptions don't overflow anymore
  - The buttons of assets wrap into several rows instead of overflowing if there isn't enough space
  - Scrolling to the map or to lists keeps them clear of the shadow of the header and scrolls to the top of the page instead of a few pixels below it
- Map:
  - The layer switcher lists layers that are added to the map while it's open
  - Relative URLs in web map links (e.g. PMTiles and XYZ) are resolved against the STAC entity instead of the page
  - Assets that are the file of a web map link that is shown on the map (e.g. PMTiles) are marked as shown and can be hidden
- Links to sortables are not listed as additional resources anymore
- Error messages show the description of STAC API errors instead of the HTTP status code, e.g. when filtering items failed
- Files with parameters in the media type, e.g. `text/plain; charset=utf-8`, can be opened in the browser like files without parameters
- Menu entries of the language chooser and the favorites export don't show the tooltip of their button anymore
- The login form shows the `description` of the `authConfig` option again

## [5.2.2] - 2026-12-15

### Changed

- Asset action `CopcViewer` opens Eptium directly, which viewer.copc.io redirects to
- Updated dependencies and translations

### Fixed

- `NASA_AMMOS_3DTiles` asset and link actions open the 3DTilesRendererJS viewer at its new location, the asset action opens the asset's URL
- `Cesium` link action works with URLs that contain an apostrophe
- `showKeywordsInItemCards` and `showKeywordsInCatalogCards` are read as booleans when set via environment variables or CLI parameters
- Date range filter:
  - Picked days start at 00:00:00 and end at 23:59:59.999 instead of the current time of day
  - The date picker opens below the input if it fits on neither side, so the month and year selection can't end up above the visible page on small screens
- Histograms of bands are shown as charts again, also histograms of assets and items (`raster:histogram`)
- Histogram charts show the number of buckets given in `buckets`, ignoring a different `count`
- The management actions don't disappear anymore after an OIDC token renewal if `transactionsRequirePreflight` is enabled
- TileJSON links for vector tiles are shown as vector tiles instead of being requested as images
- Classified GeoTIFFs show no gaps between their classes
- PMTiles raster layers repeat across the antimeridian like other layers
- Elements that STAC Browser scrolls to, e.g. the item list after using the pagination below it, aren't hidden behind the sticky header anymore
- "Show on map" scrolls to the map again
- The content below the map of catalogs, collections and items doesn't jump down anymore while the map is loading
- Assets from external hosts can be downloaded while logged in or with `requestHeaders` set

## [5.2.1] - 2026-11-23

### Added

- Widget hooks for assets (`asset-start`, `asset-actions-end`, `asset-end`), widgets in these hooks receive the asset. Widgets should set `inheritAttrs: false`, see the [widget docs](docs/widgets.md).
- Widget hook `view-catalog-intro-end` after the description of catalogs and collections
- Dates can be typed into the date pickers
- Metadata rendering for the Machine Learning Model (MLM) and Version Control System (VCS) extensions

### Changed

- Updated dependencies and translations

### Fixed

- Widgets in different hooks don't replace each other anymore (e.g. custom components without an `id`)
- Item asset definitions in collections show the asset key and don't render an empty box anymore
- Date pickers show seconds in the time picker again
- Date pickers send times that fall into a daylight saving time change of the local time zone correctly
- Date filter: the first and last day of a temporal extent can be selected in all time zones
- CQL2 filters: Strings with apostrophes or backslashes, negated filters, property names that need quotes and `between` in cql2-json are written correctly, incomplete filters are skipped
- English (UK): Some texts used American instead of British spelling

## [5.2.0] - 2026-11-09

### Security

**A vulnerability was found, an upgrade is recommended as fast as possible.**

- XSS issues fixed: Metadata values (e.g. `proj:wkt2`, `grid:code` or `processing:software`) are escaped and links with `javascript:` URLs are not clickable

### Added

- Catalogs that provide web map links (XYZ, TileJSON, PMTiles, WMTS, WMS) show a map
- New config option `displayPreviewsForChildren` controls preview images on maps showing multiple Items
- New config option `omitTimeForMidnight` to show date-only Collection temporal extents when all boundaries are midnight UTC
- SVG icons, thumbnails and previews (`image/svg+xml`) are shown, SVG files are offered for download instead of being opened
- Item Search: Support for the conformance class that requires the `collections` parameter (`item-search#require-collections`)
- Links with the relation type `source_for` open in STAC Browser
- Filters: Sortables and queryables without a title show translated labels for common fields (e.g. `properties.datetime`)
- Multiple assets can be shown on the map at once (up to 8), the most recently added asset is shown on top
- Assets that are shown on the map can be hidden again
- Web map links (XYZ, TileJSON, PMTiles, WMTS, WMS) can be shown on and hidden from the map through the list of links
- Layer switcher: Assets and web map links can be moved up and down and removed from the map

### Changed

- Code examples only load the syntax highlighting for the included code generators, which makes them load faster and the build much smaller.
  Custom code generators provide their grammar via `loadHighlightLanguage()` instead of `get highlightLanguage()`.
- Layer switcher: The layers that are rendered on top are listed first
- Confirming to show a large asset on the map applies to all assets of the page instead of only to the selected asset
- Filters: The "Default" sort option shows the configured default sort (e.g. "Default (Time of Data, Descending)") instead of pre-selecting it
- Docker: The image is based on `nginx/nginx-unprivileged:1-alpine-slim`, as `nginxinc/nginx-unprivileged` is archived. The image no longer includes the optional nginx modules.

### Fixed

- Item filters from the global search that a collection doesn't support (e.g. item IDs or free text) are no longer sent with its item filter or reported as unapplied changes
- The filter button no longer reports unapplied changes for the configured default sort order
- Icons, logos and card thumbnails that fail to load are hidden
- A page that is still loading no longer replaces the page that was navigated to in the meantime
- "Search" on external content opens the search of the catalog instead of an error page
- The catalog keeps its capabilities (e.g. search, sorting, filters) after visiting external content
- Maps showing multiple Items now send the configured authentication (headers and query parameters) and apply the source/layer customizations and `maxDisplayPixels` for each Item
- The `crossOriginMedia` option now applies to images on maps
- The fallback description in the structured data (JSON-LD) shows the catalog title instead of "undefined"
- Scientific publications without a DOI show "n/a" instead of escaped HTML, and DOI links use HTTPS
- Zarr datacubes are visualized based on the metadata of their bands (e.g. RGB data without statistics is no longer shown in white) and apply nodata values
- Maps show the attribution of assets (GeoTIFF, Zarr, GeoJSON, previews) and of their item or collection (attribution extension)
- Typo in the label for processing instructions/code links
- Catalogs, collections and items of a configured catalog in folders that share their name with a page of STAC Browser
  (e.g. `validation/` or `external/`) open correctly, their paths start with `/browse/`

## [5.1.0] - 2026-09-07

### Added

- A "Back" button on pages with external content returns to the page in the catalog from which the external content was reached
- The source popover indicates when the shown data is not part of the configured catalog
- Widget `ExternalWarning`: Shows an information on the page of a catalog, collection or item that is not part of the configured catalog

### Changed

- Show favorite button in the search cards by default
- Maps don't trap page scrolling: scroll-wheel zoom and one-finger panning require a click/tap on the map first, indicated by a hint and a highlight

### Fixed

- The Docker entrypoint and Vite config now support both forms of the JSON Schema `type` keyword (a string or an array of strings), fixing a `jq` error when setting `SB_footerLinks` via environment variables
- Tile URL templates keep their variables intact instead of percent-encoding them
- `apiCatalogPriority: "childs"` doesn't hide collection items in the sidebar anymore
- The conformance classes of the configured catalog are no longer applied to external content,
  e.g. sorting and filtering are no longer offered for (and sent to) external APIs that may not support them
- The map renders very small footprints instead of staying empty
- Maps can be panned and zoomed with the keyboard after focusing them

## [5.1.0-rc.1] - 2026-08-15

### Added

- Search filters are now preserved for collection and item searches
- Opening a collection from the collection search results carries the search criteria over into its item filters
- An indicator on the item filter toggle shows when the filters were changed but not applied yet
- Added basic support for the STAC API extensions Transactions (for Items) and Collection Transactions, including validation
  - Adds three new config options: `transactions`, `transactionsRequireLogin` and `transactionsRequirePreflight`
  - Support for external management UIs via `create-form` and `edit-form` links ([RFC 6861](https://www.rfc-editor.org/rfc/rfc6861.html)) in the "Manage" menu
- Completed authentication support for all supported methods, loading the data with the respective credentials:
  - Thumbnails, icons and logos
  - Map data
  - External viewer actions are hidden when the data requires header-based credentials that external services can't receive
- AVIF support for thumbnails
- Improved metadata rendering for Zarr, Archive, Vector and more extensions
- STAC Actions: A new pluggable interface (`StacActionPlugin`) to add action buttons for catalogs, collections and items, configurable via `stacActions.config.js`. Ships with an optional (disabled by default) `StacMap` action to open items in [stac-map](https://developmentseed.org/stac-map/).
- Favorites: Catalogs, collections and items can be marked as favorites and revisited on a new Favorites page ([#630](https://github.com/radiantearth/stac-browser/issues/630))
  - Favorites are stored locally in the browser and can be exported and imported as JSON, CSV, or STAC Catalog
  - Adds a new config option `showFavorites` to disable the functionality
- Items can be shown in a list view in addition to the card view, with the same view toggle buttons as for catalogs and collections
- Search Example Code is now also available for curl and Go
- The map can display more Zarr datasets
- New config option `getStacLayerOptions` to customize the options of the individual map layers created for STAC assets and links, e.g. to style GeoTIFF/GeoZarr layers

### Changed

- The `cardViewMode` config option now applies to item lists as well
- Protection against map visualizations that load so much data that they could slow down or freeze the browser:
  - Datasets without sufficiently small overviews are not shown on the map automatically
  - Selecting such an asset through "Show on map" asks for confirmation before displaying it
  - Adds a new config option `maxDisplayPixels` to adjust the limit, which can also be set through the root catalog

### Removed

- `multihashes` dependency not required anymore for checksum migration
- `pl`, `sentinel`, and `xarray` extensions

### Fixed

- The Search page restores the previous results when returning to it
- Temporal extents were incomplete in non-English languages
- Don't show inline sort and filter options in Collection Search
- Preserve sort in Collection Search
- Show error message when search is not actually available although conformance classes are listed
- The `IN` operator for temporal filters shows a list of datepicker inputs instead of a free-text input
- Timestamps in `IN` filters are serialized as CQL2 temporal literals instead of plain strings

## [5.0.0] - 2026-07-31

### Added

- New Widget: `Featured`
- Allow widgets to be shown conditionally
- Added `relationTypes.config.js` to allow configuring link relation types that
  - are specifically STAC and should be used to navigate to and display in STAC Browser
  - should be hidden

### Changed

- Renamed SCSS variable `$logo-image-height` to `$logo-height` and CSS variable `--sb-logo-max-height` to `--sb-logo-height`
- Added SCSS variable `$header-background` to allow overriding the gradient background of the header via SCSS as well
- `buildTileUrlTemplate` can return `null` to not pass an asset to the tile server and use client-side rendering or no rendering at all

### Fixed

- URLs that were entered with a "wrong" trailing slash (e.g. `.../v1` although the server reports `.../v1/` as its URL) are corrected based on the self link of the server response and redirected.
- Widgets that provide a custom `component` without an `id` render correctly; widget definitions with neither are skipped with an error
- Use the Bootstrap z-index values to avoid overlay issues with the sticky header
- Fix logo size calculation, avoiding the site title wrapping into multiple lines
- Share button correctly shows with rounded borders on the right side
- Web-Optimized GeoZarr assets have "Show on Map" button
- The item filter panel reacts to programmatic open/close after the page has loaded

## [5.0.0-rc.2] - 2026-06-23

### Added

- The Browse menu also loads additional Collections on demand
- Minimal Docker build test and CI workflow.
- Docker: `pathPrefix` can be set at container startup via `SB_pathPrefix` when `DYNAMIC_CONFIG` is enabled (default)

### Changed

- `getBrowserPath` for STAC Objects is not available any longer, use `toBrowserPath` or other URL comparison mechanisms instead.
  **Note:** This is commonly used in `preprocessSTAC` config option, ensure to update your `config.js`.
- Internal rewrite of how API children are maintained
- Loaded collections are cached and no longer re-fetched when returning to a page
- Header stays at the top by default and has a different design. You can disable the sticky header in the `variables.scss` by setting `$header-position` to `static`.

### Fixed

- Alternate assets are considered as thumbnail and preview candidates if the original asset can't be shown in a browser
- Redirect bare `pathPrefix` URLs to their trailing-slash form in the Docker/nginx image (e.g. `/browser` → `/browser/`)
- Geometries that cross the antimeridian are split into multi-geometries so that footprints render correctly on the map
- Fix global error handling in certain edge-cases
- Improve speed of catalog/collection duplicate detection
- Fix search link detection
- The configured default collection and item sort is also applied to the Browse menu
- More requests that fail due to missing authentication are retried after login (incl. searches and downloads)
- A failed background load no longer switches the page after login

## [5.0.0-rc.1] - 2026-06-27

### Added
- Adding `extent`s to the root catalog will restrict the Search filters
- Support free-text search for Collections in list of collections
- Add a link to Collection Search from the Collections overview page for advanced filters
- New locales:
  - Swedish
  - Russian
- New config options:
  - `catalogTitleAfterImage`: Set a different title in the header after a logo.
  - `defaultCollectionSort`: Default sort order for Collections (replaces `cardViewSort`). The new default is different from the old default behaviour.
  - `defaultItemSort`: Default sort order for Items (replaces `cardViewSort`). The new default is different from the old default behaviour.
  - `preferredAssets`: Configure which (alternate) asset is shown by default. Defaults to preferring HTTP(S) alternates; set to `false` to revert back to the previous behaviour.

### Changed

- Only show language chooser when more than one locale is available
- Restrict Collection item search date picker to collection's temporal extent
- Focus temporal extent filter for Collection item search on end of temporal extent
- Disable temporal extent filter when a single date/time is provided as temporal extent in the Collection metadata
- Better default STAC title detection within not fully loaded lists where only a URL is available
- No search / sort functionality available when a static catalog has only a subset of children loaded
- The default value for `catalogTitle` is `null` instead of `STAC Browser`.
- Improved how the title is handled

### Removed

- Removed `cardViewSort` config option in favor of `defaultCollectionSort` and `defaultItemSort`

### Fixed

- Link color on data source list selection improved
- Improve the background color for dark mode on the map text controls.
- Improve the map control background colors on dark mode.
- CQL2 text representation of array operators (`a_overlaps`, `a_contains`, `a_equals`, `a_contained_by`) now uses function-call syntax as defined by the CQL2 text grammar
- Fix loading the root route when a `catalogUrl` is set
- Fix that in some cases the `catalogUrl` is lost

## [5.0.0-beta.1] - 2026-05-12

**THIS IS A BREAKING RELEASE - MAKE SURE TO UPDATE ALL YOUR CONFIG FILES!**

### Added

- Allow manually entering bounding boxes for search
- Generate code examples for Global Item Search, Collection Search, and collection-scoped Item Search
- Inputs to enter bounding boxes for search manually
- Plugin system for widgets
- Support for Sortables
- Support `SB_CONFIG` for loading a custom config module
  - Expose `SB_CONFIG` as a Docker build argument
- Support Vite `loadEnv` for `.env` config overrides
- CQL2 / Queryables:
  - Allow negating CQL2 filters (globally and per filter)
  - Support CQL2 Advanced Comparison Operators
  - Support CQL2 Array Functions
- Ignored metadata fields can be configured in `fields.config.js`
- PlayWright tests
- Add config option `displayOverviewsForChildren` to toggle visualizing overviews for maps showing many STAC Items
- Color modes:
  - Support for dark mode (defaults to auto-detection based on system settings of the user)
  - Added `enforcedColorMode` config option to enforce a specific color mode (e.g. always show "light" mode)
  - Added a color mode switch in the header (next to the language chooser)
- Added more documentation around styling

### Changed

- Migrated from Vue.js 2 to 3 (incl. vue-router, vuex, vue-i18n, etc.)
- Migrated from vue-cli to Vite
- Migrated from BootstrapVue (Bootstrap 4) to BootstrapVueNext (Bootstrap 5)
  - Boostrap CSS variables might have been renamed, make sure to check your custom CSS
- Replaced the timepicker component, make sure to update the `datepicker.js` in any custom locales
- The config.js file needs to be updated, replace `module.exports =` with `export default`.
- The main HTML file (`public/index.html`) has moved to `index.html` and has various changes. Make sure to check any changes you made.
- The runtime config file (`public/config.js`) has been renamed to `public/runtime-config.js`
- Replaced `v-clipboard` with `@vueuse/core` clipboard support
- All link and asset actions must be updated, similarly also check all the config files for changes:
  - `i18n.t` must be replaced with `i18n.global.t`
  - You may also have to update imports of `Utils` or other constants.
    Most imports have moved to stac-js.
    For example, `Utils.isObject` is now `isObject` and can be imported from `stac-js/src/utils.js`.
- It is not needed any longer to update the path to the `runtime-config.js`, the `pathPrefix` is added automatically in the build process.
- User stay logged in across sessions (for OpenID Connect only)
- CSS declarations have been updated to reuse existing variables in favor of hardcoding certain colors etc.
- `configureBasemap` accepts an additional parameter, the VueX Store (e.g. for different basemaps depending on the color mode).

### Removed

- CLI parameters for npm commands (e.g. `npm run build -- --catalogUrl="https://example.com"`) as they are not supported by Vite. Make sure to check your CI scripts and Docker files.
- Support for customizing `authConfig` through the root catalog has been removed. Use the STAC Authentication extension instead.

### Fixed

- Handle state of downloads better and confirm leaving the page when downloading
- Better error on request to the `/collections` or `.../items` endpoints
- Collection list on Global Item Search was empty in certain situations
- Show an error message when no operator is supported for a queryable
- Don't show an "unsupported" error when only Collection Search is supported by the API
- Remove download button for ZARR assets
- Fixed authentication for assets when authentication methods is not configured in STAC Browser

## [4.0.1] - 2026-02-11

- Added a config option `footerLinks` to add links to the footer (e.g. imprint, privacy policy, etc.)
- Alphabetical sorting of badges
- Update F3D preview URL in F3D action plugin
- Prevent item and catalog cards from stretching to the entire grid width
- Prevent keywords from overlapping with temporal extent in item and catalog cards
- Improved list layout for catalogs/collections
- Fix map layer title detection for STAC Links
- Fix resolving auth and storage schemes
- Small UI improvements (e.g. icons, spacing)
- Updated dependencies and translations

## [4.0.0] - 2025-12-15

**THIS IS A BREAKING RELEASE - MAKE SURE TO UPDATE ALL YOUR CONFIG FILES!**

- Migrated from Leaflet (and stac-layer) to OpenLayers (and ol-stac)
  - New layer switcher
  - Support for multiple projections
  - Support for more advanced basemaps (e.g. Vector Tiles) - make sure to update your `basemap.config.js`, see new documentation for details
  - Support for more web-map-link types (WMS, WMTS KVP & REST, XYZ, PMTiles)
  - Read additional metadata for better default COG rendering
  - New or updated config options: `displayPreview`, `displayOverview`, `buildTileUrlTemplate`, `getMapSourceOptions`, `crs`
  - Removed config options: `geoTiffResolution`, `maxPreviewsOnMap`
  - and much more...
- Integration of stac-js into the codecase
  - Allows for more flexibility in Link and Asset actions
- Improved layout / design:
  - New header design with custom logo option (please provide feedback, we plan an even better version for v5.0)
  - New grid system for the item and catalog cards
- Locales:
  - Added Polish
  - Updated locales for several languages
- Collection Search shows a map of the results
- Support showing GeoJSON assets on the map (with a detail view)
- Improved sorting behavious in search requests with some small UI tweaks
- Show license for catalogs, if provided
- Sort the languages in the chooser using the native names
- Improved request error handling, e.g. show server error messages from response
- **BREAKING:** Configuration (in `config.js`) - see the documentation for details:
  - Removed deprecated options and related functionality for `redirectLegacyUrls` and `stacProxyUrl`
  - Renamed `maxItemsPerPage` to `maxEntriesPerPage`
  - Split config option `itemsPerPage` into `searchResultsPerPage`, `itemsPerPage`, `collectionsPerPage`
  - `allowedDomains` accepts more patterns
  - Config option `preprocessSTAC` now receives a stac-js object as parameter
  - New config option `catalogImage` to provide an logo for the header
- **Deprecation:** CLI parameters for npm commands (e.g. `npm run build -- --catalogUrl="https://example.com"`) are deprecated and will be removed in v5 as they are not supported by Vite
- Bug fixes, for example:
  - Search results display order did not match API response order #621
  - Fix number formatting in international English #639
  - Fix compatibility for OGC APIs #646
  - Make popovers work on MacOS (Safari) #655
  - Show links to prev/next/latest versions if deprecated is not set
  - CSS improvements for catalog/collection list layout
  - Handle thumbnails von S3 storage better
  - Fixed geojson.io action
  - Fixed the ability to define custom logos in the header
  - Avoid language reset after data source selection
  - Fixed item asset rendering
  - Fixed downloading of assets with relative URLs
  - `file:local_path` is correctly applied in alternative download mode
  - Fix confusing number representation in bullet point listings
  - Removed command `i18n:report`, which was not working anymore
  - Fix the default basemap config
  - Show only storage schemes that actually apply

## [3.3.5] - 2025-07-05

For releases prior to v4.0.0, please refer to the
[release notes in the GitHub Releases](https://github.com/radiantearth/stac-browser/releases).

[Unreleased]: https://github.com/radiantearth/stac-browser/compare/v5.2.2...HEAD
[5.2.2]: https://github.com/radiantearth/stac-browser/compare/v5.2.1...v5.2.2
[5.2.1]: https://github.com/radiantearth/stac-browser/compare/v5.2.0...v5.2.1
[5.2.0]: https://github.com/radiantearth/stac-browser/compare/v5.1.0...v5.2.0
[5.1.0]: https://github.com/radiantearth/stac-browser/compare/v5.1.0-rc.1...v5.1.0
[5.1.0-rc.1]: https://github.com/radiantearth/stac-browser/compare/v5.0.0...v5.1.0-rc.1
[5.0.0]: https://github.com/radiantearth/stac-browser/compare/v5.0.0-rc.2...v5.0.0
[5.0.0-rc.2]: https://github.com/radiantearth/stac-browser/compare/v5.0.0-rc.1...v5.0.0-rc.2
[5.0.0-rc.1]: https://github.com/radiantearth/stac-browser/compare/v5.0.0-beta.1...v5.0.0-rc.1
[5.0.0-beta.1]: https://github.com/radiantearth/stac-browser/compare/v4.0.1...v5.0.0-beta.1
[4.0.1]: https://github.com/radiantearth/stac-browser/compare/v4.0.0...v4.0.1
[4.0.0]: https://github.com/radiantearth/stac-browser/compare/v3.3.5...v4.0.0
[3.3.5]: https://github.com/radiantearth/stac-browser/releases/tag/v3.3.5
