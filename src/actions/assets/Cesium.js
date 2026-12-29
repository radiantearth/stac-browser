import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// See mime types discussion for 3d-tiles here and there
// https://github.com/opengeospatial/ogcapi-3d-geovolumes/issues/13
const OGC3DTILES_SUPPORTED_TYPES = [
  // 'application/json',
  'application/3dtiles+json',
];

export default class Cesium extends AssetActionPlugin {

  static url = 'https://sandcastle.cesium.com/standalone.html';

  get show() {
    return this.component.isBrowserProtocol && OGC3DTILES_SUPPORTED_TYPES.includes(this.asset.type);
  }

  get uri() {
    // https://sandcastle.cesium.com/standalone.html vs https://sandcastle.cesium.com/index.html
    let uri = URI(this.constructor.url);
    // Inserted with JSON.stringify, which quotes and escapes it as a JS string literal
    const tileset_url = this.component.href;
    const code_payload = {
      html: `
        <style> @import url(../templates/bucket.css); </style>
        <div id="cesiumContainer" class="fullSize"></div> 
      `, 
      code: `
        // No world terrain: tilesets whose heights are not ellipsoidal sink under it,
        // and zoomTo then leaves the camera on the terrain above them.
        const viewer = new Cesium.Viewer("cesiumContainer");

        try {
          const tileset = await Cesium.Cesium3DTileset.fromUrl(${JSON.stringify(tileset_url)});
          viewer.scene.primitives.add(tileset);
          await viewer.zoomTo(tileset);
        } catch (error) {
          console.log('Error loading tileset');
        } 
      `.replaceAll('        ', '')
    };
    // btoa only takes Latin-1: encode the JSON as UTF-8 bytes first
    const bytes = new TextEncoder().encode(JSON.stringify(code_payload));
    const code_str = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
    uri.addQuery('code', code_str);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Cesium Sandcastle'});
  }

}
