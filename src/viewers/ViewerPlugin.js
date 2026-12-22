import i18n from '../i18n';
import BIconFileEarmarkText from '~icons/bi/file-earmark-text';
import { getMediaType } from '../mediatypes.js';

export default class ViewerPlugin {

  // Lowercase strings without parameters or regular expressions, compared with the media type of the file by `show`
  static mediaTypes = [];

  // The viewer component, e.g. `defineAsyncComponent(() => import('...'))`
  static viewer = null;

  constructor(data, component, id) {
    this.data = data;
    this.component = component;
    this.id = id;
  }

  get show() {
    const mediaType = getMediaType(this.data.type);
    return Boolean(mediaType) && this.constructor.mediaTypes.some(type => type instanceof RegExp ? type.test(mediaType) : type === mediaType);
  }

  get viewer() {
    return this.constructor.viewer;
  }

  get icon() {
    return BIconFileEarmarkText;
  }

  get text() {
    return i18n.global.t('fileViewer.view');
  }

  // Returns a promise for the reader factory, usually a module with the factory as default export
  reader() {
    return Promise.reject(new Error('The plugin has no reader'));
  }

  async createReader(source, limits) {
    const loaded = await this.reader();
    const factory = typeof loaded === 'function' ? loaded : loaded.default;
    return factory(source, { limits });
  }

}
