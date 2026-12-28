<template>
  <FileViewerModal
    :data="data" :title="title" :loading="loading && !content" :error="error"
    :empty="content?.text === ''"
    :truncated="truncated" :size="bytes" :total="source.size"
  >
    <template v-if="content?.text">
      <Description v-if="content.format === 'markdown'" :description="content.text" :baseUrl="source.url" authImages />
      <div v-else class="file-viewer-text">{{ content.text }}</div>
    </template>
  </FileViewerModal>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import FileViewerModal from './FileViewerModal.vue';
import ViewerMixin from './ViewerMixin';
import TextContentMixin from './TextContentMixin';

export default {
  name: 'TextViewer',
  components: {
    Description: defineAsyncComponent(() => import('../Description.vue')),
    FileViewerModal
  },
  mixins: [
    ViewerMixin,
    TextContentMixin
  ]
};
</script>

<style lang="scss" scoped>
.file-viewer-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

// The note for truncated files after the last text, the last item of lists that end the file
.file-viewer-text::after,
.styled-description > :deep(:last-child:not(ul, ol)::after),
.styled-description > :deep(:is(ul, ol):last-child > li:last-child::after) {
  content: var(--file-viewer-truncated);
  font-family: var(--bs-body-font-family);
  font-style: italic;
  color: var(--bs-secondary-color);
}
</style>
