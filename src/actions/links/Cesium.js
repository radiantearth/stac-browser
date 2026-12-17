import LinkActionPlugin from "../LinkActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

export default class Cesium extends LinkActionPlugin {

  static url = 'https://sandcastle.cesium.com/standalone.html';

  get show() {
    return this.link.rel === '3d-tiles';
  }

  get uri() {
    // https://sandcastle.cesium.com/standalone.html vs https://sandcastle.cesium.com/index.html
    let uri = URI(this.constructor.url);
    // Inserted with JSON.stringify, which quotes and escapes it as a JS string literal
    const tileset_url = this.link.href;
    const code_payload = {
      html: `
        <style> @import url(../templates/bucket.css); </style>
        <div id="cesiumContainer" class="fullSize"></div> 
      `, 
      code: `
        const viewer = new Cesium.Viewer("cesiumContainer", {
          terrain: Cesium.Terrain.fromWorldTerrain(),
        });

        try {
          const tileset = await Cesium.Cesium3DTileset.fromUrl(${JSON.stringify(tileset_url)});
          viewer.scene.primitives.add(tileset);
          viewer.zoomTo(tileset);
        } catch (error) {
          console.log('Error loading tileset');
        } 
      `.replaceAll('        ', '')
    };
    const code_str = btoa(JSON.stringify(code_payload));
    uri.addQuery('code', code_str);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Cesium Sandcastle'});
  }

}
