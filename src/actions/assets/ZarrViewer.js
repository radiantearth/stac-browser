import AssetActionPlugin from "../AssetActionPlugin";
import { isMediaType, zarrMediaTypes } from "stac-js/src/mediatypes.js";
import i18n from "../../i18n";
import { URI } from 'stac-js/src/utils.js';

export default class ZarrViewer extends AssetActionPlugin {

  get show() {
    return this.component.isBrowserProtocol && isMediaType(this.asset.type, zarrMediaTypes);
  }

  get uri() {
    // Source Cooperative Zarr viewer (deck.gl-zarr), reads the store URL from `url`, see
    // https://github.com/source-cooperative/zarr-viewer/blob/main/src/state/useViewerState.ts
    const uri = URI("https://source-cooperative.github.io/zarr-viewer/");
    uri.addQuery('url', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Zarr Viewer'});
  }

}
