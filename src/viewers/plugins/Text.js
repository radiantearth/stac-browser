import { defineAsyncComponent } from 'vue';
import ViewerPlugin from '../ViewerPlugin.js';

export default class Text extends ViewerPlugin {

  static mediaTypes = ['text/plain'];

  static viewer = defineAsyncComponent(() => import('../../components/viewers/TextViewer.vue'));

  reader() {
    return import('../readers/text.js');
  }

}
