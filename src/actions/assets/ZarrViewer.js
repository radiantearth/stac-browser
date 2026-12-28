import AssetActionPlugin from "../AssetActionPlugin";
import { isMediaType, zarrMediaTypes } from "stac-js/src/mediatypes.js";
import i18n from "../../i18n";
import { URI } from 'stac-js/src/utils.js';

// Icechunk repositories have no registered media type: matched by the `.icechunk` suffix (with or without a trailing slash).
function isIcechunk(href) {
  const path = URI(href).path().replace(/\/+$/, '').toLowerCase();
  return path.endsWith('.icechunk');
}

export default class ZarrViewer extends AssetActionPlugin {

  static url = 'https://source-cooperative.github.io/zarr-viewer/';

  get show() {
    return this.component.isBrowserProtocol
      && (isMediaType(this.asset.type, zarrMediaTypes) || isIcechunk(this.asset.href));
  }

  get uri() {
    // Source Cooperative Zarr viewer (deck.gl-zarr), reads the store URL from `url`, see
    // https://github.com/source-cooperative/zarr-viewer/blob/main/src/state/useViewerState.ts
    const uri = URI(this.constructor.url);
    uri.addQuery('url', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Zarr Viewer'});
  }

}
