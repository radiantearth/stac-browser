import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

export default class CopcViewer extends AssetActionPlugin {

  static url = 'https://eptium.com/';

  get show() {
    return this.component.isBrowserProtocol && (
      this.asset.type === 'application/vnd.laszip+copc'
      ||  URI(this.asset.href).filename() === 'ept.json'
    );
  }

  get uri() {
    let uri = URI(this.constructor.url);
    uri.addQuery('r', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Eptium'});
  }

}
