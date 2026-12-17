import LinkActionPlugin from "../LinkActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

export default class Protomaps extends LinkActionPlugin {

  static url = 'https://pmtiles.io/';

  get show() {
    return this.link.rel === 'pmtiles'; 
    // could also check if this.link.type === "application/vnd.pmtiles" 
  }

  get uri() {
    let uri = URI(this.constructor.url);
    uri.hash(`url=${encodeURIComponent(this.link.href)}`);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Protomaps'});
  }

}
