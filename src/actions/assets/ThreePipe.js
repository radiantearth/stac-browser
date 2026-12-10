import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";
import { tooLargeToDownload } from "./fileSize.js";

// obj & ply files are usually with mime-type text/plain
const THREEPIPE_SUPPORTED_TYPES = [
  'model/gltf-binary',
  'model/gltf+json',
  'application/fbx',
];
// The extension ThreePipe needs (`ext`) when the href has none
const THREEPIPE_TYPE_EXTS = {
  'model/gltf-binary': 'glb',
  'model/gltf+json': 'gltf',
  'application/fbx': 'fbx',
};
// below is usually text/plain
const THREEPIPE_SUPPORTED_FILEEXTS = ['obj', 'ply', 'fbx', 'glb', 'gltf', 'stl', 'usdz', 'drc', '3dm', '3mf'];
export default class ThreePipe extends AssetActionPlugin {

  static url = 'https://threepipe.org/examples/tweakpane-editor/';

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    return this.component.isBrowserProtocol
      && (
        THREEPIPE_SUPPORTED_TYPES.includes(this.asset.type)
        || THREEPIPE_SUPPORTED_FILEEXTS.includes(suffix)
      )
      && !tooLargeToDownload(this.asset); // downloads the whole file
  }

  get uri() {
    // Reads `model` (or `m`), and `ext` (or `model-extension`) for the loader, see
    // https://github.com/repalash/threepipe/blob/master/examples/tweakpane-editor/script.ts
    let uri = URI(this.constructor.url);
    uri.addQuery("model", this.component.href);
    const ext = THREEPIPE_TYPE_EXTS[this.asset.type];
    if (!URI(this.component.href).suffix() && ext) {
      uri.addQuery("ext", ext);
    }
    return uri;
  }


  get text() {
    return i18n.global.t('actions.openIn', {service: 'ThreePipe'});
  }

}
