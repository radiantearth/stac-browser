import AssetActionPlugin from "../AssetActionPlugin";
import { cogMediaTypes, isMediaType } from "stac-js/src/mediatypes.js";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

export default class CogViewer extends AssetActionPlugin {

  static url = 'https://source-cooperative.github.io/cog-viewer/';

  get show() {
    return this.component.isBrowserProtocol && isMediaType(this.asset.type, cogMediaTypes);
  }

  get uri() {
    // Source Cooperative COG viewer (deck.gl-raster), docs:
    // https://github.com/source-cooperative/cog-viewer#url-parameters
    const uri = URI(this.constructor.url);
    uri.addQuery('url', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'COG Viewer'});
  }

}
