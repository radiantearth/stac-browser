import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// See mime types discussion for 3d-tiles here and there
// https://github.com/opengeospatial/ogcapi-3d-geovolumes/issues/13
const OGC3DTILES_SUPPORTED_TYPES = [
  // 'application/json',
  'application/3dtiles+json',
];

export default class NASA_AMMOS_3DTiles extends AssetActionPlugin {

  static url = 'https://nasa-ammos.github.io/3DTilesRendererJS/three/index.html';

  get show() {
    return this.component.isBrowserProtocol && OGC3DTILES_SUPPORTED_TYPES.includes(this.asset.type);
  }

  get uri() {
    let uri = URI(this.constructor.url);
    uri.hash(this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'NASA-AMMOS 3DTilesRendererJS'});
  }

}
