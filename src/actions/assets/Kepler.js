import AssetActionPlugin from "../AssetActionPlugin";
import { geojsonMediaType, isMediaType } from "stac-js/src/mediatypes.js";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";
import { tooLargeToDownload } from "./fileSize.js";

// kepler.gl picks the loader from the file extension of the URL, so both the media type
// and the extension are checked. See the list of supported formats in
// https://github.com/keplergl/kepler.gl/blob/master/src/constants/src/dataset.ts
const KEPLER_SUPPORTED_TYPES = [
  'text/csv',
  geojsonMediaType,
  'application/vnd.apache.parquet',
  'application/x-parquet',
  'application/vnd.apache.arrow.file',
  'application/vnd.flatgeobuf',
  'application/x-flatgeobuf',
];
const KEPLER_SUPPORTED_FILEEXTS = ['csv', 'geojson', 'parquet', 'arrow', 'fgb'];

export default class Kepler extends AssetActionPlugin {

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    return this.component.isBrowserProtocol
      && KEPLER_SUPPORTED_FILEEXTS.includes(suffix)
      && (typeof this.asset.type === 'undefined' || isMediaType(this.asset.type, KEPLER_SUPPORTED_TYPES))
      && !tooLargeToDownload(this.asset); // downloads the whole file
  }

  get uri() {
    // Docs: the demo app loads a remote file passed in `mapUrl`, see
    // https://github.com/keplergl/kepler.gl/blob/master/examples/demo-app/src/app.tsx
    const uri = URI("https://kepler.gl/demo");
    uri.addQuery('mapUrl', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'kepler.gl'});
  }

}
