# Actions <!-- omit in toc -->

STAC Browser has a pluggable interface to share or open assets, catalogs, collections, items and links with other services, which we call "actions".

An action adds a button to an asset, catalog, collection, item or link if certain requirements are met, which can then be executed by users.
For example, you could open COPC files in a dedicated COPC Viewer, which otherwise you could only download.

- [User Guide](#user-guide)
  - [Assets](#assets)
  - [Catalogs, Collections and Items](#catalogs-collections-and-items)
  - [Links](#links)
- [Developer Guide](#developer-guide)

## User Guide

### Assets

The following actions are available:

- `Cesium`: Allows to open OGC 3D Tiles (media type `application/3dtiles+json`) files through the Cesium Sandcastle at <https://sandcastle.cesium.com>.
- `CogViewer`: Allows to open Cloud-Optimized GeoTIFFs (COG) through the Source Cooperative COG Viewer at <https://source-cooperative.github.io/cog-viewer/>, where users can set the rendering themselves, e.g. the color ramp and value range of a single-band asset such as a DEM.
- `CopcViewer`: Allows to open Cloud-Optimized Point Cloud (COPC, media type `application/vnd.laszip+copc`) files through Eptium at <https://eptium.com>.
- `F3D`: Allows to open 3D models (media types `model/gltf-binary` and `application/fbx`, or file extensions `obj`, `ply`, `fbx`, `glb` and `stl`) through the F3D Web Viewer at <https://f3d.app/viewer/>.
- `Felt`: Allows to open GeoTIFF, GeoJSON and KML/KMZ files through Felt at <https://felt.com/map/>.
- `GeoJsonIo`: Allows to open GeoJSON files through [geojson.io](https://geojson.io).
- `GeoParquetInfo`: Allows to open (Geo)Parquet files (media types `application/vnd.apache.parquet` and `application/x-parquet`) through the GeoParquet Viewer at <https://geoparquet.info>.
- `Kepler`: Allows to open CSV, GeoJSON, (Geo)Parquet, Arrow and FlatGeobuf files (file extensions `csv`, `geojson`, `parquet`, `arrow` and `fgb`, or `json` with the GeoJSON media type) in [kepler.gl](https://kepler.gl/demo), to combine, style and filter them.
- `NASA_AMMOS_3DTiles`: Allows to open OGC 3D Tiles (media type `application/3dtiles+json`) files through the 3DTilesRendererJS viewer at <https://nasa-ammos.github.io/3DTilesRendererJS/three/index.html>.
- `ParquetTable`: Allows to open (Geo)Parquet files (media types `application/vnd.apache.parquet` and `application/x-parquet`, or file extensions `parquet` and `geoparquet`) as a table through the Source Cooperative Parquet Table viewer at <https://source-cooperative.github.io/parquet-table/>.
- `Placemark`: Allows to open GeoJSON, FlatGeobuf, KML, KMZ, GPX and TopoJSON files (by file extension, or `json` with the GeoJSON media type) via HTTPS through [Placemark](https://play.placemark.io).
- `Potree`: Allows to open Cloud-Optimized Point Cloud (COPC, media type `application/vnd.laszip+copc`) and Potree files (file names `cloud.js`, `metadata.json`, `ept.json`) files through the Potree Viewer at <https://potree-loader.iconem.com/>.
- `Protomaps`: Allows to open PMTiles (media type `application/vnd.pmtiles`) files through PMTiles Viewer at <https://pmtiles.io>.
- `SuperSplat`: Allows to open 3D Gaussian Splats (file extensions `splat`, `ksplat`, `spz`, `sog`, `lcc`, `lcc2`, `gsaf` and `.compressed.ply`, plus `.ply`, `meta.json` and `lod-meta.json` when the media type or a role mentions splat or Gaussian) through the SuperSplat editor at <https://superspl.at/editor>.
- `ThreePipe`: Allows to open 3D models (media types `model/gltf-binary`, `model/gltf+json`, and `application/fbx`, or file extensions `obj`, `ply`, `fbx`, `glb`, `gltf`, `stl`, `usdz`, `drc`, `3dm` and `3mf`) through the ThreePipe editor at <https://threepipe.org/examples/tweakpane-editor/>.
- `ZarrViewer`: Allows to open Zarr stores (Zarr media types) and Icechunk repositories (`.icechunk`) through the Source Cooperative Zarr Viewer at <https://source-cooperative.github.io/zarr-viewer/>.

All actions for assets are stored in the folder [`src/actions/assets`](../src/actions/assets) if you want to inspect them.

The actions can be enabled by adding them to the [`assetActions.config.js`](../assetActions.config.js) file.
Open the file and you'll see a number of imports and exports.
Import the file for the action that you want to enable, e.g. for Felt:

```js
import Felt from './src/actions/assets/Felt.js';
```

The path is fixed to `./src/actions/assets/`, the file extension is always `.js`.
In-between add the file name from the list above.
The import name should be the file name without extension (i.e. `Felt` again).

Lastly, add the import name to the list of exports, e.g.

```js
export default {
  OtherAction,
  Felt
};
```

Save the file and restart / rebuild STAC Browser.

### Catalogs, Collections and Items

The following actions are available:

- `FavoriteCard`: Adds a button to the catalog, collection and item cards to add/remove them to/from the favorites. Requires `showFavorites` to be enabled in the config. By default, the button is shown on all pages with cards. To hide it on specific pages, set `showInBrowse` or `showInSearch` to `false` after the import in `stacActions.config.js`, e.g. `FavoriteCard.showInBrowse = false;`.
- `stac-map`: Allows to open items through stac-map at <https://developmentseed.org/stac-map/>.

All actions for catalogs, collections and items are stored in the folder [`src/actions/stac`](../src/actions/stac) if you want to inspect them.

The actions can be enabled by adding them to the [`stacActions.config.js`](../stacActions.config.js) file.
Open the file and you'll see a number of imports and exports.
Import the file for the action that you want to enable, e.g. for stac-map:

```js
import StacMap from './src/actions/stac/StacMap.js';
```

The path is fixed to `./src/actions/stac/`, the file extension is always `.js`.
In-between add the file name from the list above.
The import name should be the file name without extension (i.e. `StacMap` again).

Lastly, add the import name to the list of exports, e.g.

```js
export default {
  OtherAction,
  StacMap
};
```

Save the file and rebuild / restart STAC Browser.

### Links

The following actions are available:

- `Cesium`: Allows to open OGC 3D Tiles (relation type `3d-tiles`, see [web-map-links extension](https://github.com/stac-extensions/web-map-links/blob/v1.2.0/README.md#3d-tiles)) files through the Cesium Sandcastle at <https://sandcastle.cesium.com>.
- `Felt`: Allows to open XYZ tile services (relation type `xyz`, see [web-map-links extension](https://github.com/stac-extensions/web-map-links/blob/v1.2.0/README.md#xyz)) files through Felt at <https://felt.com/map/>.
- `NASA_AMMOS_3DTiles`: Allows to open OGC 3D Tiles (relation type `3d-tiles`, see [web-map-links extension](https://github.com/stac-extensions/web-map-links/blob/v1.2.0/README.md#3d-tiles)) files through the 3DTilesRendererJS viewer at <https://nasa-ammos.github.io/3DTilesRendererJS/three/index.html>.
- `Protomaps`: Allows to open PMTiles (relation type `pmtiles`, see [web-map-links extension](https://github.com/stac-extensions/web-map-links/blob/v1.2.0/README.md#pmtiles)) files through PMTiles Viewer at <https://pmtiles.io>.

All actions for links are stored in the folder [`src/actions/links`](../src/actions/links) if you want to inspect them.

The actions can be enabled by adding them to the [`linkActions.config.js`](../linkActions.config.js) file.
Open the file and you'll see a number of imports and exports.
Import the file for the action that you want to enable, e.g. for PMTiles / Protomaps:

```js
import Protomaps from './src/actions/links/Protomaps.js';
```

The path is fixed to `./src/actions/links/`, the file extension is always `.js`.
In-between add the file name from the list above.
The import name should be the file name without extension (i.e. `Protomaps` again).

Lastly, add the import name to the list of exports, e.g.

```js
export default {
  OtherAction,
  Protomaps
};
```

Save the file and rebuild / restart STAC Browser.

## Developer Guide

Implementing actions for assets, catalogs/collections/items and links follows a very similar pattern.
The main difference is that each kind of action implements its own interface:

- assets implement the [`AssetActionPlugin` interface](../src/actions/AssetActionPlugin.js) and are stored in the folder [`src/actions/assets`](../src/actions/assets)
- catalogs, collections and items implement the [`StacActionPlugin` interface](../src/actions/StacActionPlugin.js) and are stored in the folder [`src/actions/stac`](../src/actions/stac)
- links implement the [`LinkActionPlugin` interface](../src/actions/LinkActionPlugin.js) and are stored in the folder [`src/actions/links`](../src/actions/links)

All interfaces look as follows:

- `constructor(data: object, component: Vue, id: string)`
  - `data`: The asset, catalog, collection, item or link object. It is available in the class through `this.asset` (for assets), `this.object` (for catalogs/collections/items) and `this.link` (for links).
  - `component`: The parent Asset/StacActions/Link Vue component (available in the class through `this.component`)
  - `id`: Internal ID of the asset, catalog, collection, item or link, not meant to be used.
- `get btnOptions() : object`
  - This should return an object of button options, see [VueBootstrap b-button](https://bootstrap-vue.org/docs/components/button/#component-reference) for details. Returns `href`, `rel` (only for links) and `target` (set to `_blank`) by default.
- `get onClick() : function(event: MouseEvent)`
  - Returns a function that accepts a [MouseEvent](https://developer.mozilla.org/de/docs/Web/API/MouseEvent). This is the action to execute in case no `href` is set.
- `get uri() : string`
  - Returns the URL to use as `href` for the button/link. This should a valid URL that a browser can navigate to, including the asset, object or link URL as a query parameter or so.
- `get show() : boolean`
  - Return `true` if the action should be shown for the given asset, catalog, collection, item or link. Return `false` otherwise, default to `false`.
- `get text() : string`
  - Returns the text that is displayed for the button, defaults to "Open". Should be using the [i18n methods](https://vue-i18n.intlify.dev/api/general.html) to localize the text.
- `get icon() : Vue`
  - Returns a Vue component that should be the icon for the button. Defaults to the `box-arrow-up-right` icon, see the [Bootstrap Icons list](https://icones.js.org/collection/bi) for other icons that can be imported through `~icons/bi/<name>` (via [unplugin-icons](https://github.com/unplugin/unplugin-icons)).

- `static url : string`
  - The base URL of the external service that the action opens, without the asset, object or link URL. Use it in `uri` through `this.constructor.url`. For the actions shipped with STAC Browser, a weekly CI job checks that these URLs still work.

Each action should at least implement custom behaviour for `uri`, `show` and `text`.

It is recommended to inspect the existing actions to get an impression of what is possible and how it is implemented.

Some notes:

- It is recommended to use `URI` from stac-js for URL manipulations, it comes packaged with STAC Browser anyway. Example:

  ```js
  import { URI } from 'stac-js/src/utils.js';
  const parsed = URI("https://my.example/stac?a=b");
  ```

- It can be helpful to use the Vue component that is available through `this.component`, for example:
  - `this.component.href` is the absolute asset URL (while `this.asset.href` could be relative or absolute)
  - `this.component.isBrowserProtocol` returns whether it's a http/https URL
  - `this.asset.type` / `this.link.type` contains the media type of the asset/link
  - `this.object.isItem` / `this.object.isCollection` returns whether the STAC object is an Item or a Collection

To enable a newly implemented action in STAC Browser, please follow the [User Guide](#user-guide).
