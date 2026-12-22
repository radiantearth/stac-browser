<template>
  <div class="text-viewer">
    <ViewerStatus :loading="loading && !content" :error="error" :truncated="truncated" :size="bytes" :total="source.size" />
    <template v-if="content">
      <p v-if="!content.text" class="file-viewer-note mb-0">{{ $t('fileViewer.empty') }}</p>
      <Description v-else-if="content.format === 'markdown'" :description="content.text" :baseUrl="source.url" />
      <div v-else class="file-viewer-text">{{ content.text }}</div>
      <p v-if="truncated" class="file-viewer-note mt-3 mb-0">{{ $t('fileViewer.truncatedEnd') }}</p>
    </template>
  </div>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import ViewerMixin from './ViewerMixin';
import TextContentMixin from './TextContentMixin';
import ViewerStatus from './ViewerStatus.vue';

export default {
  name: 'TextViewer',
  components: {
    Description: defineAsyncComponent(() => import('../Description.vue')),
    ViewerStatus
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
.file-viewer-note {
  font-style: italic;
  color: var(--bs-secondary-color);
}
</style>
