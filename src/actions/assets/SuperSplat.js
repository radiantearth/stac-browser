import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// There's no registered media type for 3D Gaussian Splats yet, so rely on file extensions.
// PLY is left out on purpose: most PLY files are meshes or point clouds, not splats.
const SUPERSPLAT_SUPPORTED_FILEEXTS = ['splat', 'ksplat', 'spz', 'sog'];

export default class SuperSplat extends AssetActionPlugin {

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    return this.component.isBrowserProtocol && SUPERSPLAT_SUPPORTED_FILEEXTS.includes(suffix);
  }

  get uri() {
    // Docs: `load` (repeatable) and optional `filename` query parameters, see
    // https://github.com/playcanvas/supersplat/blob/main/src/main.ts
    // The file name tells SuperSplat which loader to use, so pass it in case the URL has a query string.
    const uri = URI("https://superspl.at/editor");
    uri.addQuery('load', this.component.href);
    uri.addQuery('filename', URI(this.component.href).filename());
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'SuperSplat'});
  }

}
