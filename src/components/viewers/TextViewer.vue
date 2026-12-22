<template>
  <div class="text-viewer">
    <ViewerStatus :loading="loading && !content" :error="error" :truncated="truncated" :size="bytes" :total="source.size" />
    <template v-if="content">
      <Description v-if="content.format === 'markdown'" :description="content.text" :baseUrl="source.url" />
      <div v-else class="file-viewer-text">{{ content.text }}</div>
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
  font-family: var(--bs-font-monospace);
  font-size: 0.875rem;
}
</style>
