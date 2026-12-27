<template>
  <section class="assets mb-4">
    <h2 v-if="displayTitle">{{ displayTitle }}</h2>
    <b-accordion>
      <Asset
        v-for="asset in assets" :asset="asset" :expand="expand(asset)"
        :definition="definition" :key="asset.getKey()"
      />
    </b-accordion>
  </section>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import { BAccordion } from 'bootstrap-vue-next';

export default {
  name: 'Assets',
  components: {
    Asset: defineAsyncComponent(() => import('./Asset.vue')),
    BAccordion
  },
  inject: {
    mapSelection: { default: null }
  },
  props: {
    assets: {
      type: Array,
      required: true
    },
    definition: {
      type: Boolean,
      default: false
    },
    title: {
      type: String,
      default: null
    },
    autoExpand: {
      type: Boolean,
      default: false
    }
  },
  computed: {
    displayTitle() {
      if (this.title === null) {
        let langKey = this.definition ? 'assets.inItems' : 'stacAssets';
        return this.$t(langKey, this.assets.length);
      }
      else {
        return this.title;
      }
    },
    // The only asset of an Item apart from its thumbnails
    onlyAsset() {
      if (!this.autoExpand) {
        return null;
      }
      let assets = this.assets.filter(asset => !this.mapSelection?.isThumbnail(asset));
      if (assets.length === 0) {
        assets = this.assets;
      }
      return assets.length === 1 ? assets[0] : null;
    }
  },
  methods: {
    expand(asset) {
      if (this.definition) {
        return false; // Don't expand assets for Item Asset Definitions
      }
      else if (asset === this.onlyAsset) {
        return true;
      }
      return null; // Let asset decide (e.g. depending on roles)
    }
  }
};
</script>
