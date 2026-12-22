import { defineAsyncComponent } from 'vue';
import ViewerPlugin from './ViewerPlugin.js';

export default class XLSX extends ViewerPlugin {

  static mediaTypes = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

  static viewer = defineAsyncComponent(() => import('../components/viewers/TableViewer.vue'));

  reader() {
    return import('./readers/xlsx.js');
  }

}
