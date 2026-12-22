import { defineAsyncComponent } from 'vue';

export default {
  component: defineAsyncComponent(() => import('../../components/viewers/TextViewer.vue')),
  mediaTypes: ['text/plain'],
  reader: () => import('../readers/text.js')
};
