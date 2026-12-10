import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// There's no registered media type for 3D Gaussian Splats yet, so rely on file extensions.
// Plain PLY is left out on purpose: most PLY files are meshes or point clouds, not splats; `.compressed.ply` is
// PlayCanvas's compressed splat format.
const SUPERSPLAT_SUPPORTED_FILEEXTS = ['splat', 'ksplat', 'spz', 'sog'];
// SOG (`meta.json`) and LOD (`lod-meta.json`) entry points: only when the media type or a role says splat, since
// many unrelated sidecars share those names.
const SUPERSPLAT_HINTED_FILENAMES = ['meta.json', 'lod-meta.json'];

function isSplatHinted(asset) {
  const roles = Array.isArray(asset.roles) ? asset.roles : [];
  return [asset.type || '', ...roles].some(s => typeof s === 'string' && /splat/i.test(s));
}

export default class SuperSplat extends AssetActionPlugin {

  get show() {
    if (!this.component.isBrowserProtocol) {
      return false;
    }
    const uri = URI(this.asset.href);
    const filename = uri.filename().toLowerCase();
    return SUPERSPLAT_SUPPORTED_FILEEXTS.includes(uri.suffix().toLowerCase())
      || filename.endsWith('.compressed.ply')
      || (SUPERSPLAT_HINTED_FILENAMES.includes(filename) && isSplatHinted(this.asset));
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
