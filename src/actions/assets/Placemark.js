import AssetActionPlugin from "../AssetActionPlugin";
import { geojsonMediaType, isMediaType } from "stac-js/src/mediatypes.js";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";
import { tooLargeToDownload } from "./fileSize.js";

// Placemark fetches the whole file and picks its importer from the file extension, so both
// the media type and the extension are checked. See the importers in
// https://github.com/placemark/placemark/tree/main/app/lib/convert
const PLACEMARK_SUPPORTED_TYPES = [
  geojsonMediaType,
  'text/csv',
  'text/tab-separated-values',
  'application/vnd.flatgeobuf',
  'application/x-flatgeobuf',
  'application/vnd.google-earth.kml+xml',
  'application/vnd.google-earth.kmz',
  'application/gpx+xml',
];
const PLACEMARK_SUPPORTED_FILEEXTS = ['geojson', 'geojsonl', 'csv', 'tsv', 'fgb', 'kml', 'kmz', 'gpx', 'topojson'];

export default class Placemark extends AssetActionPlugin {

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    return this.component.isBrowserProtocol
      && PLACEMARK_SUPPORTED_FILEEXTS.includes(suffix)
      && (typeof this.asset.type === 'undefined' || isMediaType(this.asset.type, PLACEMARK_SUPPORTED_TYPES))
      && !tooLargeToDownload(this.asset); // downloads the whole file
  }

  get uri() {
    // Docs: the `load` parameter takes an https URL, see `UrlAPI` in
    // https://github.com/placemark/placemark/blob/main/app/components/placemark_play.tsx
    const uri = URI("https://play.placemark.io/");
    uri.addQuery('load', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Placemark'});
  }

}
