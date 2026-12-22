import { defineAsyncComponent } from 'vue';
import ViewerPlugin from '../ViewerPlugin.js';

export default class Markdown extends ViewerPlugin {

  static mediaTypes = ['text/markdown', 'text/x-markdown'];

  static viewer = defineAsyncComponent(() => import('../../components/viewers/TextViewer.vue'));

  reader() {
    return import('../readers/text.js').then(module => module.markdown);
  }

}
