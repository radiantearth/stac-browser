import AssetActionPlugin from "../AssetActionPlugin";
import { URI } from 'stac-js/src/utils.js';
import i18n from "../../i18n";

// Source Cooperative's Parquet table viewer (hyparquet). It reads the footer, then the row groups it
// shows, by HTTP range requests, so it is kept for large files.
const PARQUET_TYPES = [
  'application/vnd.apache.parquet', // Official
  'application/x-parquet', // Unofficial
];
const PARQUET_FILEEXTS = ['parquet', 'geoparquet'];

export default class ParquetTable extends AssetActionPlugin {

  static url = 'https://source-cooperative.github.io/parquet-table/';

  get show() {
    const suffix = URI(this.asset.href).suffix().toLowerCase();
    return this.component.isBrowserProtocol
      && (PARQUET_TYPES.includes(this.asset.type) || PARQUET_FILEEXTS.includes(suffix));
  }

  get uri() {
    // Reads `url`; `iframe=true` drops its header, see
    // https://github.com/source-cooperative/parquet-table/blob/main/src/App.tsx
    const uri = URI(this.constructor.url);
    uri.addQuery('iframe', 'true');
    uri.addQuery('url', this.component.href);
    return uri;
  }

  get text() {
    return i18n.global.t('actions.openIn', {service: 'Parquet Table'});
  }

}
