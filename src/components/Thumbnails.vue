<template>
  <div class="previews">
    <div class="content">
      <button
        v-for="thumbnail in thumbnails" :key="thumbnail.href" type="button"
        class="thumbnail-button" @click="open(thumbnail)"
      >
        <AuthImage
          class="thumbnail" :src="thumbnail.getAbsoluteUrl()" :alt="titleOf(thumbnail)" :reference="thumbnail"
          :crossorigin="crossOriginMedia" show-broken
        />
      </button>
    </div>
    <ImageViewer v-if="viewed" v-model="viewerShown" :data="viewed" :plugin="plugin" @hidden="viewed = null" />
  </div>
</template>

<script>
import { mapState } from 'vuex';
import { defineAsyncComponent } from 'vue';
import ImagePlugin from '../viewers/Image.js';
import Utils from '../utils';

// Thumbnails always open in the image viewer, also if it's not enabled in viewers.config.js
export default {
  name: 'Thumbnails',
  components: {
    AuthImage: defineAsyncComponent(() => import('./AuthImage.vue')),
    ImageViewer: defineAsyncComponent(() => import('./viewers/ImageViewer.vue'))
  },
  props: {
    thumbnails: {
      type: Array,
      required: true
    }
  },
  data() {
    return {
      viewed: null,
      viewerShown: false
    };
  },
  computed: {
    ...mapState(['crossOriginMedia']),
    plugin() {
      return new ImagePlugin(this.viewed, this, 'Image');
    }
  },
  methods: {
    titleOf(thumbnail) {
      return thumbnail.title || Utils.assetFilename(thumbnail);
    },
    open(thumbnail) {
      this.viewed = thumbnail;
      this.viewerShown = true;
    }
  }
};
</script>

<style lang="scss">
@import '../theme/variables.scss';

#stac-browser {
  .previews {
    height: $map-height;
    box-sizing: border-box;
    overflow: auto;

    .thumbnail-button {
      display: inline-block;
      padding: 1px;
      border: 1px solid $body-bg;
      margin: 5px;
      border-radius: $border-radius;
      background: none;

      &:hover {
        border-color: $dark;
      }
    }

    .content {
      text-align: center;

      .thumbnail {
        max-width: 100%;
        max-height: 335px;
        border-radius: $border-radius;
      }
    }
  }
}

[data-bs-theme="dark"] {
  #stac-browser {
    .previews {
      .thumbnail-button {
        border: 1px solid $body-bg-dark;

        &:hover {
          border-color: $light;
        }
      }
    }
  }
}
</style>
