import { defineAsyncComponent } from 'vue';
import ViewerPlugin from './ViewerPlugin.js';

export default class JSON extends ViewerPlugin {

  static mediaTypes = ['application/json', 'text/json', /^[a-z]+\/[^/]+\+json$/];

  static viewer = defineAsyncComponent(() => import('../components/viewers/StructuredViewer.vue'));

  reader() {
    return import('./readers/JSON.js');
  }

}
