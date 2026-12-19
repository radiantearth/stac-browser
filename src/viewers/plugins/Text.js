export default {
  group: 'text',
  mediaTypes: ['text/plain'],
  reader: () => import('../readers/text.js')
};
