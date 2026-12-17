import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// obj & ply files are usually with mime-type text/plain 
const PROTOMAPS_SUPPORTED_TYPES = [
  'application/vnd.pmtiles',
];

export default class Protomaps extends AssetActionPlugin {

  static url = 'https://pmtiles.io/';

  get show() {
    // Rather check if .pmtiles substring present in this.asset.href or simply this.component.filename.endsWith('pmtiles')
    return this.component.isBrowserProtocol && (
      PROTOMAPS_SUPPORTED_TYPES.includes(this.asset.type)
      ||  URI(this.asset.href).suffix() === 'pmtiles'
    );
  }

  get uri() {
    let uri = URI(this.constructor.url);
    uri.hash(`url=${encodeURIComponent(this.component.href)}`);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Protomaps'});
  }

}
