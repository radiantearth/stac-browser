<template>
  <FileViewerModal :data="data" :title="title" :loading="!loaded && !error" :error="error">
    <div ref="image" class="file-viewer-image">
      <FullscreenButton v-if="loaded" :element="() => $refs.image" />
      <AuthImage
        :src="data.getAbsoluteUrl()" :alt="title" :crossorigin="crossOriginMedia"
        @load="loaded = true" @error="error = $t('fileViewer.imageError')"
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
    FileViewerModal,
    FullscreenButton: defineAsyncComponent(() => import('../FullscreenButton.vue'))
  },
  mixins: [
    ViewerMixin
  ],
  data() {
    return {
      loaded: false
    };
  },
  computed: {
    ...mapState(['crossOriginMedia'])
  }
};
</script>

<style lang="scss" scoped>
.file-viewer-image {
  position: relative;

  > img {
    display: block;
    max-width: 100%;
    height: auto;
    margin: 0 auto;
  }

  // Aligned with the top of the image and the right edge of the other elements in the dialog
  > .fullscreen-button {
    position: absolute;
    top: 0;
    right: 0;
  }

  &.fullscreen {
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: var(--bs-body-bg);

    > img {
      max-height: 100%;
    }

    > .fullscreen-button {
      top: 1rem;
      right: 1rem;
    }
  }
}
</style>
