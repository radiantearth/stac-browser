import { defineAsyncComponent } from 'vue';
import ViewerPlugin from './ViewerPlugin.js';

export default class Csv extends ViewerPlugin {

  static mediaTypes = ['text/csv', 'text/tab-separated-values'];

  static viewer = defineAsyncComponent(() => import('../components/viewers/TableViewer.vue'));

  reader() {
    return import('./readers/csv.js');
  }

}
