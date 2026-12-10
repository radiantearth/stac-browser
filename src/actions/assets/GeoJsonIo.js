import AssetActionPlugin from "../AssetActionPlugin";
import { geojsonMediaType } from "stac-js/src/mediatypes.js";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";
import { tooLargeToDownload } from "./fileSize.js";

export default class GeoJsonIo extends AssetActionPlugin {

  static url = 'https://geojson.io';

  get show() {
    // downloads the whole file
    return this.component.isBrowserProtocol && geojsonMediaType === this.asset.type && !tooLargeToDownload(this.asset);
  }

  get uri() {
    // Docs: https://github.com/mapbox/geojson.io/blob/main/API.md
    const uri = URI(this.constructor.url);
    const encoded = encodeURIComponent(this.component.href);
    uri.fragment(`data=data:text/x-url,${encoded}`);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'geojson.io'});
  }

}
