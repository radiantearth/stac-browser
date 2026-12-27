<template>
  <FileViewerModal :data="data" :title="title" :loading="!loaded && !error" :error="error">
    <div ref="zoom" class="file-viewer-zoom overflow-auto">
      <button type="button" class="file-viewer-zoom-button" :class="{ zoomed }" :disabled="!loaded" @click="toggleZoom">
        <span class="visually-hidden">{{ zoomLabel }}</span>
        <AuthImage
          class="file-viewer-image img-fluid d-block" :src="data.getAbsoluteUrl()" :alt="title" :crossorigin="crossOriginMedia"
          @load="loaded = true; error = null" @error="loaded = false; error = $t('fileViewer.imageError')"
        />
      </button>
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
    ...mapState(['crossOriginMedia']),
    zoomLabel() {
      return this.zoomed ? this.$t('mapping.zoom.out.description') : this.$t('mapping.zoom.in.description');
    }
  },
  methods: {
    async toggleZoom(event) {
      if (this.zoomed) {
        this.zoomed = false;
        return;
      }
      // Position of the click in the fitted image (0 to 1), the center for the keyboard
      const img = this.$refs.zoom.querySelector('img');
      const click = event.detail > 0 && event.target === img;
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
  max-height: var(--file-viewer-height, 60vh);
}

.file-viewer-zoom-button {
  display: block;
  max-width: 100%;
  margin: 0 auto;
  padding: 0;
  border: 0;
  background: none;
  cursor: zoom-in;

  &.zoomed {
    max-width: none;
    cursor: zoom-out;
  }
}

.file-viewer-image {
  max-height: var(--file-viewer-height, 60vh);

  .zoomed > & {
    max-width: none;
    max-height: none;
  }
}
</style>
