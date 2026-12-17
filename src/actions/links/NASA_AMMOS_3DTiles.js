import LinkActionPlugin from "../LinkActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

export default class NASA_AMMOS_3DTiles extends LinkActionPlugin {

  static url = 'https://nasa-ammos.github.io/3DTilesRendererJS/three/index.html';

  get show() {
    return this.link.rel === '3d-tiles';
  }

  get uri() {
    let uri = URI(this.constructor.url);
    uri.hash(this.link.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'NASA-AMMOS 3DTilesRendererJS'});
  }

}
