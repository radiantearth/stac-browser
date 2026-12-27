import { toRaw } from 'vue';
import Utils from '../utils';
import { mapGetters } from 'vuex';
import { stacBrowserSpecialHandling } from "../rels";
import { mapboxStyleMediaType } from 'ol-stac/mapboxStyle.js';

// Each layer needs a WebGL context, of which browsers only allow a few
export const MAX_SHOWN_ON_MAP = 8;

export default {
  provide() {
    return {
      mapSelection: {
        show: ref => this.showAsset(ref),
        hide: ref => this.hideAsset(ref),
        move: (ref, offset) => this.moveAsset(ref, offset),
        isShown: ref => this.isShown(ref),
        isOnMap: ref => this.isOnMap(ref),
        isSelected: ref => this.isSelected(ref),
        isThumbnail: ref => this.isThumbnail(ref),
        isDefaultStyle: ref => this.isDefaultStyle(ref),
        canManage: ref => this.canManage(ref),
        getRevealed: () => this.revealedDataSource
      }
    };
  },
  data() {
    return {
      tabIds: {
        map: 'map',
        thumbnails: 'thumbnails'
      },
      tab: null,
      shownOnMap: [],
      styledOnMap: [],
      selectedDataSources: null,
      revealedDataSource: null
    };
  },
  computed: {
    ...mapGetters(['data']),
    hasAssets() {
      return this.assets.length > 0;
    },
    assets() {
      if (!this.data) {
        return [];
      }
      return this.data.getAssets();
    },
    hasThumbnails() {
      return this.thumbnails.length > 0;
    },
    thumbnails() {
      if (!this.data) {
        return [];
      }
      return this.data.getThumbnails(true, null, true);
    },
    additionalLinks() {
      if (!this.data) {
        return [];
      }
      return this.data.getLinksWithOtherRels(stacBrowserSpecialHandling)
        .filter(link => link.rel !== 'preview' || !link.canBrowserDisplayImage());
    }
  },
  methods: {
    isReferenceEqual(a, b) {
      // Web map links can share the URL, but differ in other properties (e.g. the WMS layers)
      if (a?.isLink || b?.isLink) {
        // The STAC data may be wrapped in a reactive proxy
        if (toRaw(a) === toRaw(b)) {
          return true;
        }
        // An asset can be the file of a web map link (e.g. PMTiles), which shows the same data
        const [link, other] = a?.isLink ? [a, b] : [b, a];
        return Boolean(other?.isAsset) && other.getAbsoluteUrl() === link.getAbsoluteUrl();
      }
      if (!a?.isAsset || !b?.isAsset) {
        return false;
      }
      if (a === b) {
        return true;
      }
      if (a.getAbsoluteUrl() === b.getAbsoluteUrl()) {
        return true;
      }
      if (a.isAlternate) {
        return this.isReferenceEqual(a.getContext(), b);
      }
      if (b.isAlternate) {
        return this.isReferenceEqual(a, b.getContext());
      }
      return false;
    },
    // Shown on the map while the map is visible
    isShown(ref) {
      return this.tab === this.tabIds.map && this.isOnMap(ref);
    },
    isOnMap(ref) {
      return this.shownOnMap.some(shown => this.isReferenceEqual(shown, ref));
    },
    isSelected(ref) {
      return Boolean(this.selectedDataSources?.some(selected => this.isReferenceEqual(selected, ref)));
    },
    canManage(ref) {
      // Only the assets and links of this STAC entity, not of its children
      let context = ref?.getContext?.();
      while (context?.isAsset) {
        context = context.getContext();
      }
      return Boolean(context) && toRaw(context) === toRaw(this.data);
    },
    getSelection() {
      // The default style is applied anyway, it doesn't need to be selected
      return (this.selectedDataSources || this.shownOnMap.filter(ref => !this.isDefaultStyle(ref))).slice();
    },
    isThumbnail(asset) {
      return this.thumbnails.some(t => this.isReferenceEqual(t, asset));
    },
    showAsset(asset) {
      this.tab = this.tabIds.map;
      const selection = this.getSelection()
        .filter(ref => !this.isReferenceEqual(ref, asset) && !this.isReplacedStyle(ref));
      if (selection.length >= MAX_SHOWN_ON_MAP) {
        this.$store.commit('showGlobalError', {
          message: this.$t('mapping.maxLayers', {max: MAX_SHOWN_ON_MAP})
        });
        return;
      }
      // The last data source is rendered on top, ol-stac identifies them by the (raw) objects
      selection.push(toRaw(asset));
      this.selectedDataSources = selection;
      // Also shows the layer if it was hidden through the layer switcher
      this.revealedDataSource = { ref: asset };
      Utils.scrollTo(this.$el.querySelector('.maps-preview'));
    },
    hideAsset(asset) {
      const isStyle = asset?.type === mapboxStyleMediaType;
      const styled = this.styledOnMap.filter(({data, style}) => this.isReferenceEqual(isStyle ? style : data, asset));
      const selection = this.getSelection();
      const position = selection.findIndex(ref => this.isReferenceEqual(ref, asset));
      let hidden = [asset];
      let added = [];
      if (isStyle) {
        // The data stays on the map with its default style
        added = styled.map(({data}) => data).filter(data => !selection.some(ref => this.isReferenceEqual(ref, data)));
      }
      else {
        // The style that is applied to the data would show the data again
        hidden = hidden.concat(styled.map(({style}) => style).filter(Boolean));
      }
      const result = selection.filter(ref => !hidden.some(h => this.isReferenceEqual(ref, h)) && !this.isReplacedStyle(ref));
      const at = position >= 0 ? Math.min(position, result.length) : result.length;
      result.splice(at, 0, ...added.map(data => toRaw(data)));
      this.selectedDataSources = result;
    },
    isReplacedStyle(ref) {
      // A selected style that isn't applied, e.g. because another selected style replaces it
      return ref?.type === mapboxStyleMediaType
        && !this.styledOnMap.some(({style}) => this.isReferenceEqual(style, ref));
    },
    isDefaultStyle(ref) {
      // The style that is applied to its data anyway, hiding it would apply it again
      return this.styledOnMap.some(({style, defaultStyle}) =>
        this.isReferenceEqual(style, ref) && this.isReferenceEqual(defaultStyle, ref));
    },
    moveAsset(asset, offset) {
      const selection = this.getSelection();
      const from = selection.findIndex(ref => this.isReferenceEqual(ref, asset));
      const to = from + offset;
      if (from < 0 || to < 0 || to >= selection.length) {
        return;
      }
      selection.splice(to, 0, selection.splice(from, 1)[0]);
      this.selectedDataSources = selection;
    },
    dataChanged(data, styled) {
      if (Array.isArray(data)) {
        this.shownOnMap = data;
      }
      else {
        this.shownOnMap = [];
      }
      this.styledOnMap = Array.isArray(styled) ? styled : [];
    },
    handleEmptyMap() {
      if (this.hasThumbnails) {
        this.tab = this.tabIds.thumbnails;
      }
    }
  }
};
