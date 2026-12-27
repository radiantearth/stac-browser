<template>
  <FileViewerModal :data="data" :title="title" :loading="!loaded && !error" :error="error">
    <div ref="image" class="file-viewer-image position-relative">
      <FullscreenButton v-if="loaded" class="position-absolute" :element="() => $refs.image" />
      <AuthImage
        class="img-fluid d-block m-auto" :src="data.getAbsoluteUrl()" :alt="title" :crossorigin="crossOriginMedia"
        :reference="data"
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
  > .fullscreen-button {
    top: 0.25rem;
    right: 0.25rem;
  }

  // Fits the image on the screen, the auto margins center it
  &.fullscreen {
    display: flex;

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
