<template>
  <FileViewerModal
    :data="data" :title="title" :loading="loading && !content" :error="error"
    :empty="content?.text === ''"
    :truncated="truncated" :size="bytes" :total="source.size"
  >
    <CodeHighlighted v-if="content?.text" class="structured-code" :code="content.text" :languageLoader="highlight ? content.language : null" :downloadable="false" />
  </FileViewerModal>
</template>

<script>
import FileViewerModal from './FileViewerModal.vue';
import ViewerMixin from './ViewerMixin';
import TextContentMixin from './TextContentMixin';
import CodeHighlighted from '../CodeHighlighted.vue';

export default {
  name: 'StructuredViewer',
  components: {
    CodeHighlighted,
    FileViewerModal
  },
  mixins: [
    ViewerMixin,
    TextContentMixin
  ],
  computed: {
    highlight() {
      return Boolean(this.content.language) && !this.content.invalid && this.content.text.length <= this.limits.maxHighlightLength;
    }
  }
};
</script>

<style lang="scss" scoped>
// Both scrollbars stay visible in the modal, long lines are not wrapped like in other code boxes
.structured-code :deep(.code-scroll) {
  max-height: 60vh;
}

// Uses the height of the maximized dialog
.modal-fullscreen .structured-code :deep(.code-scroll) {
  max-height: calc(100vh - 11rem);
}

// The note for truncated files after the last text
.structured-code :deep(code::after) {
  content: var(--file-viewer-truncated);
  font-family: var(--bs-body-font-family);
  font-style: italic;
  color: var(--bs-secondary-color);
}
</style>
