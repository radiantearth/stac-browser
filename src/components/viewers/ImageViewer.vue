<template>
  <FileViewerModal :data="data" :title="title" :loading="!loaded && !error" :error="error">
    <div ref="zoom" class="file-viewer-zoom overflow-auto">
      <AuthImage
        class="file-viewer-image img-fluid d-block m-auto" :class="{ zoomed }" tabindex="0"
        :src="data.getAbsoluteUrl()" :alt="title" :crossorigin="crossOriginMedia"
        @click="toggleZoom" @keydown.enter="toggleZoom"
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
  },
  methods: {
    async toggleZoom(event) {
      if (this.zoomed) {
        this.zoomed = false;
        return;
      }
      // Position of the click in the fitted image (0 to 1), the center for the keyboard
      const img = event.target;
      const click = event.type === 'click';
      const x = click ? event.offsetX / img.clientWidth : 0.5;
      const y = click ? event.offsetY / img.clientHeight : 0.5;
      this.zoomed = true;
      await this.$nextTick();
      // Shows the clicked point in the center
      const box = this.$refs.zoom;
      box.scrollTo(x * img.clientWidth - box.clientWidth / 2, y * img.clientHeight - box.clientHeight / 2);
    }
  }
};
</script>

<style lang="scss" scoped>
// Keeps both scrollbars visible when the image is shown in its natural size
.file-viewer-zoom {
  --file-viewer-image-height: 60vh;
  max-height: var(--file-viewer-image-height);
}

.modal-fullscreen .file-viewer-zoom {
  --file-viewer-image-height: calc(100vh - 11rem);
}

.file-viewer-image {
  max-height: var(--file-viewer-image-height);
  cursor: zoom-in;

  &.zoomed {
    max-width: none;
    max-height: none;
    cursor: zoom-out;
  }
}
</style>
