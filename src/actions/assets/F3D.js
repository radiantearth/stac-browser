import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";
import { tooLargeToDownload } from "./fileSize.js";

// obj & ply files are usually with mime-type text/plain
const F3D_SUPPORTED_TYPES = [
  'model/gltf-binary',
  'application/fbx',
];
// below is usually text/plain. No glTF (.gltf, model/gltf+json): f3d fetches the one file, so a glTF with a separate
// .bin draws nothing ThreePipe loads those.
const F3D_SUPPORTED_FILEEXTS = ['obj', 'ply', 'fbx', 'glb', 'stl'];
export default class F3D extends AssetActionPlugin {

  static url = 'https://f3d.app/viewer/';

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    return this.component.isBrowserProtocol
      && (
        F3D_SUPPORTED_TYPES.includes(this.asset.type)
        || F3D_SUPPORTED_FILEEXTS.includes(suffix)
      )
      && !tooLargeToDownload(this.asset); // downloads the whole file
  }

  get uri() {
    // The web viewer moved from /web/ to /viewer; it reads the model URL from the hash, `#model=<url>`, and picks the
    // loader from its file name, see https://github.com/f3d-app/f3d/pull/1596
    let uri = URI(this.constructor.url);
    uri.addQuery("model", this.component.href);
    uri = uri.toString().replace('?', '#');
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'f3d.app'});
  }

}
