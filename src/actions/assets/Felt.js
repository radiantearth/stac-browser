import { geojsonMediaType, geotiffMediaTypes } from "stac-js/src/mediatypes.js";
import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// For more options see https://feltmaps.notion.site/Upload-Anything-b26d739e80184127872faa923b55d232
const FELT_SUPPORTED_TYPES = geotiffMediaTypes.concat([
  geojsonMediaType,
  'application/vnd.google-earth.kml+xml',
  'application/vnd.google-earth.kmz',
]);

export default class Felt extends AssetActionPlugin {

  static url = 'https://felt.com/map/new';

  get show() {
    return this.component.isBrowserProtocol && FELT_SUPPORTED_TYPES.includes(this.asset.type);
  }

  get uri() {
    // Docs: https://feltmaps.notion.site/Open-in-Felt-Button-22765a3427ff45e0a70218dca3f8acc0
    let uri = URI(this.constructor.url);
    uri.addQuery('layer_urls[]', this.component.href);
    // todo: add title from STAC entity
    // todo: add lat/lon from item/collection: lat=57.14926&lon=-2.09348
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Felt'});
  }

}
