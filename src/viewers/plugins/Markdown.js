export default {
  group: 'text',
  mediaTypes: ['text/markdown', 'text/x-markdown'],
  reader: () => import('../readers/text.js').then(module => module.markdown)
};
