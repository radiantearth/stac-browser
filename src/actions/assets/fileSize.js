// Viewers that download the whole file into the browser before showing anything (geojson.io, kepler.gl, Placemark,
// f3d.app, ThreePipe) are hidden for assets whose `file:size` is above this many bytes: kepler.gl spins forever on a
// 230 MB GeoParquet. Viewers that read byte ranges (COG, Zarr, PMTiles, 3D Tiles, COPC, Parquet) are kept whatever the size,
// and so is every viewer when the catalog states no size: nothing is fetched to find it out.
export const MAX_FULL_DOWNLOAD_BYTES = 50 * 1024 * 1024;

export function tooLargeToDownload(asset) {
  const size = asset?.['file:size'];
  return typeof size === 'number' && size > MAX_FULL_DOWNLOAD_BYTES;
}
