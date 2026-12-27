import { defineAsyncComponent } from 'vue';
import { size } from 'stac-js/src/utils.js';
import { browserImageTypes } from 'stac-js/src/mediatypes.js';
import BIconFileEarmarkImage from '~icons/bi/file-earmark-image';
import i18n from '../i18n';
import ViewerPlugin from './ViewerPlugin.js';

// Shows images with an image element instead of a reader, so it works without CORS
export default class Image extends ViewerPlugin {

  static mediaTypes = browserImageTypes;

  static viewer = defineAsyncComponent(() => import('../components/viewers/ImageViewer.vue'));

  get show() {
    // Image elements can't send the headers of the asset or link
    return super.show && size(this.data.headers) === 0;
  }

  get icon() {
    return BIconFileEarmarkImage;
  }

  get text() {
    return i18n.global.t('fileViewer.viewImage');
  }

}
