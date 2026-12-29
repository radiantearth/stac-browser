import AssetActionPlugin from "../AssetActionPlugin";
import { geojsonMediaType, isMediaType } from "stac-js/src/mediatypes.js";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// Placemark fetches the whole file and picks its importer from the file extension, so both
// the media type and the extension are checked. See the importers in
// https://github.com/placemark/placemark/tree/main/app/lib/convert
// No CSV/TSV: through `load` they're imported without coordinate columns, so nothing is placed on the map.
const PLACEMARK_SUPPORTED_TYPES = [
  geojsonMediaType,
  'application/vnd.flatgeobuf',
  'application/x-flatgeobuf',
  'application/vnd.google-earth.kml+xml',
  'application/vnd.google-earth.kmz',
  'application/gpx+xml',
];
const PLACEMARK_SUPPORTED_FILEEXTS = ['geojson', 'geojsonl', 'fgb', 'kml', 'kmz', 'gpx', 'topojson'];

export default class Placemark extends AssetActionPlugin {

  static url = 'https://play.placemark.io/';

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    // Placemark only loads https URLs
    if (URI(this.component.href).protocol() !== 'https') {
      return false;
    }
    // GeoJSON is often stored as .json, which the viewer detects by its content
    if (suffix === 'json') {
      return this.asset.type === geojsonMediaType;
    }
    return PLACEMARK_SUPPORTED_FILEEXTS.includes(suffix)
      && (typeof this.asset.type === 'undefined' || isMediaType(this.asset.type, PLACEMARK_SUPPORTED_TYPES));
  }

  get uri() {
    // Docs: the `load` parameter takes an https URL, see `UrlAPI` in
    // https://github.com/placemark/placemark/blob/main/app/components/placemark_play.tsx
    const uri = URI(this.constructor.url);
    uri.addQuery('load', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Placemark'});
  }

}
