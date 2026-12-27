<template>
  <FileViewerModal :data="data" :title="title" :loading="!loaded && !error" :error="error">
    <div class="overflow-auto">
      <AuthImage
        class="file-viewer-image img-fluid d-block m-auto" :class="{ zoomed }" tabindex="0"
        :src="data.getAbsoluteUrl()" :alt="title" :crossorigin="crossOriginMedia"
        @click="zoomed = !zoomed" @keydown.enter="zoomed = !zoomed"
        @load="loaded = true; error = null" @error="loaded = false; error = $t('fileViewer.imageError')"
      />
    </div>
  </FileViewerModal>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import { mapState } from 'vuex';
import FileViewerModal from './FileViewerModal.vue';
import ViewerMixin from './ViewerMixin';

export default {
  name: 'ImageViewer',
  components: {
    AuthImage: defineAsyncComponent(() => import('../AuthImage.vue')),
    FileViewerModal
  },
  mixins: [
    ViewerMixin
  ],
  data() {
    return {
      loaded: false,
      // Shows the image in its natural size instead of fitting it
      zoomed: false
    };
  },
  computed: {
    ...mapState(['crossOriginMedia'])
  }
};
</script>

<style lang="scss" scoped>
.file-viewer-image {
  cursor: zoom-in;
}

// Fits the image into the maximized dialog
.modal-fullscreen .file-viewer-image {
  max-height: calc(100vh - 11rem);
}

// After the rule above, which has the same specificity
.file-viewer-image.zoomed {
  max-width: none;
  max-height: none;
  cursor: zoom-out;
}
</style>
