<template>
  <div class="map-container">
    <div ref="map" class="map" :id="mapId" tabindex="0" role="region" :aria-label="$t('map')">
      <!-- this will be filled by OpenLayers -->
      <LayerControl :map="map" :maxZoom="maxZoom" />
      <TextControl v-if="empty" :map="map" :text="$t('mapping.nodata')" />
      <TextControl v-else-if="!hasBasemap" :map="map" :text="$t('mapping.nobasemap')" />
      <div class="focus-hint" :class="{visible: focusHint}">{{ $t('mapping.focusHint') }}</div>
    </div>
    <ConfirmModal
      v-model="showDisplayLimitModal" :title="$t('mapping.displayLimit.title')"
      :confirmLabel="$t('mapping.displayLimit.showAnyway')" @confirm="showAnyway"
    >
      <p>{{ $t('mapping.displayLimit.message') }}</p>
    </ConfirmModal>
    <div ref="target" class="popover-target" />
    <b-popover
      v-if="popover && selection" show manual placement="auto"
      :target="selection.target" :teleport-to="container" class="map-popover"
      :boundary-padding="10"
    >
      <section class="popover-children">
        <Items v-if="selection.type === 'items'" :stac="stac" :items="selection.children" showControls enforceView="cards" />
        <Catalogs v-else-if="selection.type === 'collections'" collectionsOnly enforceView="cards" :stac="stac" :catalogs="selection.children" />
        <Features v-else :features="selection.children" />
      </section>
      <div class="text-center">
        <b-button variant="danger" @click="resetSelection">{{ $t('mapping.close') }}</b-button>
      </div>
    </b-popover>
  </div>
</template>

<script>
import { defineAsyncComponent, toRaw } from 'vue';
import MapMixin from './maps/MapMixin.js';
import LayerControl from './maps/LayerControl.vue';
import TextControl from './maps/TextControl.vue';
import { mapState } from 'vuex';
import Select from 'ol/interaction/Select';
import StacLayer from 'ol-stac';
import { getStacObjectsForEvent, getStyle } from 'ol-stac/util.js';
import { STACReference } from 'stac-js';
import MapUtils from './maps/mapUtils.js';
import GeoJSON from 'ol/format/GeoJSON.js';

const selectStyle = getStyle('#ff0000', 2, null);
let mapId = 0;

export default {
  name: 'MapView',
  components: {
    BPopover: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BPopover)),
    ConfirmModal: defineAsyncComponent(() => import('../components/ConfirmModal.vue')),
    Features: defineAsyncComponent(() => import('../components/Features.vue')),
    Catalogs: defineAsyncComponent(() => import('../components/Catalogs.vue')),
    Items: defineAsyncComponent(() => import('../components/Items.vue')),
    LayerControl,
    TextControl
  },
  mixins: [
    MapMixin
  ],
  provide() {
    return {
      layerVisibilityChanged: () => this.$emit('changed', this.getShownData(), this.getStyledData())
    };
  },
  inject: {
    mapSelection: { default: null }
  },
  props: {
    stac: {
      type: Object,
      default: null
    },
    dataSources: {
      type: Array,
      default: null
    },
    children: {
      type: Object,
      default: null
    },
    popover: {
      type: Boolean,
      default: false
    }
  },
  emits: ['empty', 'changed'],
  data() {
    return {
      selection: null,
      clickPosition: { x: 0, y: 0 },
      empty: false,
      selector: null,
      mapId: `map-${++mapId}`,
      displayLimitError: null,
      focusHint: false,
    };
  },
  computed: {
    ...mapState(['displayPreviewsForChildren', 'displayOverviewsForChildren']),
    container() {
      if (this.isFullScreen) {
        return '#' + this.mapId;
      }
      else {
        return '#stac-browser';
      }
    },
    childrenOptions() {
      const showItems = this.children && this.children.isItemCollection;
      return {
        displayPreview: showItems && this.displayPreviewsForChildren,
        displayOverview: showItems && this.displayOverviewsForChildren
      };
    },
    showDisplayLimitModal: {
      get() {
        return this.displayLimitError !== null;
      },
      set(value) {
        // Confirming resets the error before the modal closes
        if (!value && this.displayLimitError !== null) {
          this.displayLimitError = null;
          this.hideRejected();
        }
      }
    }
  },
  watch: {
    async stac() {
      await this.showStacLayer();
    },
    async dataSources(dataSources) {
      if (!this.stacLayer) {
        return;
      }
      this.displayLimitError = null;
      await this.stacLayer.setDataSources(dataSources);
    },
    async children() {
      if (!this.stacLayer) {
        return;
      }
      this.displayLimitError = null;
      if (this.ignoreDisplayLimit) {
        // Re-enable the display limit, it was only confirmed for the
        // previously selected asset
        this.ignoreDisplayLimit = false;
        this.map.removeLayer(this.stacLayer);
        this.addStacLayer();
        return;
      }
      // The selection may change at the same time, e.g. from children to an asset
      await this.stacLayer.setDataSources(this.dataSources || null, false);
      await this.stacLayer.setChildren(this.children, this.childrenOptions, false);
      await this.stacLayer.updateLayers();
      this.fit();
    },
    empty(empty) {
      if (empty) {
        this.$emit('empty');
      }
    },
    selection(selection) {
      if (!selection && this.selector) {
        this.selector.getFeatures().clear();
      }
    }
  },
  created() {
    // These are created here and not in data() to avoid them being reactive
    this.stacLayer = null;
    this.ignoreDisplayLimit = false;
    this.rejectedDataSources = [];
    this.focusHintTimer = null;
    if (this.mapSelection) {
      this.$watch(() => this.mapSelection.getRevealed(), revealed => this.reveal(revealed?.ref));
    }
  },
  async mounted() {
    // Explain that the map must be focused before it reacts to scroll zoom and touch panning
    this.$refs.map.addEventListener('wheel', this.onGatedInteraction, { passive: true });
    this.$refs.map.addEventListener('touchmove', this.onGatedInteraction, { passive: true });
    this.$refs.map.addEventListener('focusin', this.hideFocusHint);
    await this.showStacLayer();
  },
  beforeUnmount() {
    clearTimeout(this.focusHintTimer);
  },
  methods: {
    async showStacLayer() {
      this.map = null;
      this.stacLayer = null;
      this.displayLimitError = null;
      this.ignoreDisplayLimit = false;

      // Only interact with a focused map to avoid trapping page scrolling
      await this.createMap(this.$refs.map, true);

      if (this.stac) {
        this.addStacLayer();
      }
    },
    addStacLayer() {
      const options = Object.assign({}, this.stacLayerOptions, {
        // Don't set the URL here, as it is already set in the STAC object and is read-only.
        // url: this.stac.getAbsoluteUrl(),
        data: this.stac,
        children: this.children,
        dataSources: this.dataSources || null,
        displayWebMapLink: true,
        disableMigration: true,
        childrenOptions: this.childrenOptions
      });
      if (this.ignoreDisplayLimit) {
        options.maxDisplayPixels = Infinity;
      }
      this.stacLayer = new StacLayer(options);
      this.stacLayer.on('error', event => {
        if (event.error?.name === 'DisplayLimitError') {
          // The asset needs to load more data than ol-stac deems safe;
          // offer to display it anyway (see showAnyway)
          this.displayLimitError = event.error;
          if (event.error.asset) {
            this.rejectedDataSources.push(event.error.asset);
          }
        }
        else {
          console.warn(event);
        }
        this.fit();
      });
      this.stacLayer.on('sourceready', this.fit);
      this.stacLayer.on('layersready', () => {
        this.empty = this.stacLayer.isEmpty();
        this.$emit('changed', this.getShownData(), this.getStyledData(), true);
      });
      this.map.addLayer(this.stacLayer);

      if (this.popover) {
        this.selector = new Select({
          multi: true,
          style: selectStyle,
          layers: (layer) => {
            if (this.children) {
              // For item selection
              return false;
            }
            else {
              // For feature selection
              const stac = layer.get('stac');
              return stac && stac.isAsset;
            }
          }
        });
        this.selector.on('select', (event) => {
          // For feature selection
          this.selection = null;
          this.setTargetPosition(event.mapBrowserEvent);
          const features = this.selector.getFeatures();
          if (features.getLength() > 0) {
            const writer = new GeoJSON();
            this.selection = {
              target: this.$refs.target,
              type: 'features',
              items: features.getArray().map(f => writer.writeFeatureObject(f))
            };
          }
        });
        this.map.addInteraction(this.selector);
        this.map.on('singleclick', async (event) => {
          // For item selection
          this.selection = null;
          if (this.children) {
            this.setTargetPosition(event);
            this.selector.getFeatures().clear();
            const features = this.selector.getFeatures();
            const container = this.stacLayer.getData();
            const objects = await getStacObjectsForEvent(event, container, features, 5);
            if (objects.length > 0) {
              this.selection = {
                target: this.$refs.target,
                type: this.children.isCollectionCollection ? 'collections': 'items',
                children: objects
              };
            }
          }
        });
        this.map.on('change', () => this.selection = null);
        this.map.on('movestart', () => this.selection = null);
      }
    },
    setTargetPosition(event) {
      // The event doesn't contain a target element for the popover to attach to.
      // Thus we move a hidden target element to the click position and attach the popover to it.
      // See also https://github.com/bootstrap-vue/bootstrap-vue/issues/5285
      this.$refs.target.style.left = event.pixel[0] + 'px';
      this.$refs.target.style.top = event.pixel[1] + 'px';
    },
    fit() {
      const extent = this.stacLayer.getExtent();
      if (extent) {
        // Update the sizes, otherwise the fit will not work properly and compute a wrong zoom level
        this.map.updateSize();
        this.map.getView().fit(extent, { padding: [50,50,50,50], maxZoom: this.maxZoom });
      }
    },
    resetSelection() {
      this.selection = null;
    },
    onGatedInteraction() {
      if (this.$refs.map.contains(document.activeElement)) {
        return;
      }
      this.focusHint = true;
      clearTimeout(this.focusHintTimer);
      this.focusHintTimer = setTimeout(() => this.focusHint = false, 2000);
    },
    hideFocusHint() {
      clearTimeout(this.focusHintTimer);
      this.focusHint = false;
    },
    hideRejected() {
      if (!this.mapSelection) {
        return;
      }
      this.rejectedDataSources.forEach(ref => this.mapSelection.hide(ref));
      this.rejectedDataSources = [];
    },
    reveal(ref) {
      if (!ref || !this.stacLayer) {
        return;
      }
      // Styles are revealed through the layers that they are applied to
      this.stacLayer.getLayersArray()
        .filter(layer => [layer.get('stac'), layer.get('stacStyle')].some(stac => stac && toRaw(stac) === toRaw(ref)))
        .forEach(layer => layer.setVisible(true));
    },
    showAnyway() {
      this.displayLimitError = null;
      this.ignoreDisplayLimit = true;
      this.rejectedDataSources = [];
      this.map.removeLayer(this.stacLayer);
      this.addStacLayer();
    },
    getShownData() {
      if (!this.stacLayer) {
        return null;
      }
      return this.stacLayer.getLayers().getArray()
        .filter(layer => MapUtils.isLayerVisible(this.map, layer))
        // The style asset that ol-stac applied to the layer is shown, too
        .flatMap(layer => [layer.get('stac'), layer.get('stacStyle')])
        .filter(stac => stac instanceof STACReference);
    },
    getStyledData() {
      if (!this.stacLayer) {
        return [];
      }
      // Also for hidden layers, the style is still applied to the data
      return this.stacLayer.getLayers().getArray()
        .filter(layer => layer.get('stacStyle') || layer.get('stacDefaultStyle'))
        .map(layer => ({
          data: layer.get('stac'),
          style: layer.get('stacStyle') || null,
          defaultStyle: layer.get('stacDefaultStyle') || null
        }));
    }
  }
};
</script>

<style lang="scss">
@import "../theme/map.scss";

#stac-browser {
  .map-popover {
    max-width: 400px;
  }

  .map > .focus-hint {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 1rem;
    background-color: rgba(0, 0, 0, 0.4);
    color: #fff;
    opacity: 0;
    transition: opacity 0.3s;
    pointer-events: none;

    &.visible {
      opacity: 1;
    }
  }

  .popover-target {
    width: 1px;
    height: 1px;
    opacity: 0;
    position: absolute;
    top: -1px;
    left: -1px;
  }
  
  .popover-children {
    max-height: 500px;
    overflow: auto;
    margin-top: -0.5rem;
    margin-left: -0.75rem;
    margin-right: -0.75rem;
    padding: 0.5rem 0.75rem 0  0.75rem;

    .items, .features, .catalogs {
      margin-bottom: 0 !important;
    }

    .card-columns {
      column-count: 1;
    }
  }
}
</style>
