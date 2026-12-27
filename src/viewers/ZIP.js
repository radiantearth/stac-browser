import { defineAsyncComponent } from 'vue';
import ViewerPlugin from './ViewerPlugin.js';

export default class ZIP extends ViewerPlugin {

  static mediaTypes = ['application/zip', /^application\/[^/]+\+zip$/];

  static viewer = defineAsyncComponent(() => import('../components/viewers/ArchiveViewer.vue'));

  reader() {
    return import('./readers/ZIP.js');
  }

}
