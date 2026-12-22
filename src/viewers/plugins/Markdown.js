import { defineAsyncComponent } from 'vue';

export default {
  component: defineAsyncComponent(() => import('../../components/viewers/TextViewer.vue')),
  mediaTypes: ['text/markdown', 'text/x-markdown'],
  reader: () => import('../readers/text.js').then(module => module.markdown)
};
