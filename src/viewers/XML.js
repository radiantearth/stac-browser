import { defineAsyncComponent } from 'vue';
import ViewerPlugin from './ViewerPlugin.js';

export default class XML extends ViewerPlugin {

  static mediaTypes = ['application/xml', 'text/xml', /^[a-z]+\/[^/]+\+xml$/];

  static viewer = defineAsyncComponent(() => import('../components/viewers/StructuredViewer.vue'));

  reader() {
    return import('./readers/XML.js');
  }

}
