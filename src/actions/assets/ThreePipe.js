import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// obj & ply files are usually with mime-type text/plain 
const THREEPIPE_SUPPORTED_TYPES = [
  'model/gltf-binary', 
  'model/gltf+json',
  'application/fbx',
];
// below is usually text/plain
const THREEPIPE_SUPPORTED_FILEEXTS = ['obj', 'ply', 'fbx', 'glb', 'gltf', 'stl', 'usdz'];
export default class ThreePipe extends AssetActionPlugin {

  static url = 'https://threepipe.org/examples/tweakpane-editor/';

  get show() {
    const suffix = URI(this.asset.href).suffix();
    return this.component.isBrowserProtocol && (
      THREEPIPE_SUPPORTED_TYPES.includes(this.asset.type)
      || THREEPIPE_SUPPORTED_FILEEXTS.some(ext => (suffix === ext))
    );
  }

  get uri() {
    let uri = URI(this.constructor.url);
    uri.addQuery("model", this.component.href); 
    return uri;
  }


  get text() {
    return i18n.global.t('actions.openIn', {service: 'ThreePipe'});
  }

}
