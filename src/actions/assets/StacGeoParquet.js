import AssetActionPlugin from "../AssetActionPlugin";
import i18n from "../../i18n";
import { PARQUET_MEDIA_TYPES } from "../../stac-geoparquet/assets.js";
import { toVirtualUrl } from "../../stac-geoparquet/url.js";
import BIconSearch from '~icons/bi/search';

const roles = ['collection-mirror', 'stac-items'];

export default class StacGeoParquet extends AssetActionPlugin {

  get show() {
    const store = this.component.$store;
    return Boolean(store?.state.stacGeoParquet)
      && this.component.isBrowserProtocol
      && PARQUET_MEDIA_TYPES.includes(this.asset.type)
      && Array.isArray(this.asset.roles) && this.asset.roles.some(role => roles.includes(role));
  }

  get btnOptions() {
    return {
      to: this.component.$store.getters.toBrowserPath(toVirtualUrl(this.component.href))
    };
  }

  get icon() {
    return BIconSearch;
  }

  get text() {
    return i18n.global.t('actions.browseStacGeoParquet');
  }

}
