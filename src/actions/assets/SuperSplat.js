import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// Every format SuperSplat imports (src/import-formats.ts in playcanvas/supersplat): PLY, SPLAT, KSPLAT, SPZ, SOG,
// XGRIDS LCC, animated GSAF; unpacked SOG (`meta.json`) and streamed SOG (`lod-meta.json`). There's no registered
// media type for 3D Gaussian Splats yet, so rely on file names. `.compressed.ply` is always a splat; a plain `.ply`
// (most are meshes or point clouds), `meta.json` and `lod-meta.json` (common sidecar names) only when the media type
// or a role says splat or Gaussian.
const SUPERSPLAT_SUPPORTED_FILEEXTS = ['splat', 'ksplat', 'spz', 'sog', 'lcc', 'lcc2', 'gsaf'];
const SUPERSPLAT_HINTED_FILENAMES = ['meta.json', 'lod-meta.json'];

function isSplatHinted(asset) {
  const roles = Array.isArray(asset.roles) ? asset.roles : [];
  return [asset.type || '', ...roles].some(s => typeof s === 'string' && /splat|gaussian|3dgs/i.test(s));
}

export default class SuperSplat extends AssetActionPlugin {

  static url = 'https://superspl.at/editor';

  get show() {
    if (!this.component.isBrowserProtocol) {
      return false;
    }
    const uri = URI(this.asset.href);
    const filename = uri.filename().toLowerCase();
    return SUPERSPLAT_SUPPORTED_FILEEXTS.includes(uri.suffix().toLowerCase())
      || filename.endsWith('.compressed.ply')
      || ((SUPERSPLAT_HINTED_FILENAMES.includes(filename) || filename.endsWith('.ply')) && isSplatHinted(this.asset));
  }

  get uri() {
    // Docs: `load` (repeatable) and optional `filename` query parameters, see
    // https://github.com/playcanvas/supersplat/blob/main/src/main.ts
    // The file name tells SuperSplat which loader to use, so pass it in case the URL has a query string.
    const uri = URI(this.constructor.url);
    uri.addQuery('load', this.component.href);
    uri.addQuery('filename', URI(this.component.href).filename());
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'SuperSplat'});
  }

}
