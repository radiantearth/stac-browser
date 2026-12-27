<template>
  <div>
    <b-button-group class="actions href-actions" :vertical="vertical" :size="size" v-if="href">
      <b-button variant="danger" v-if="requiresAuth" tag="a" tabindex="0" :id="`popover-href-${id}-btn`" @click="handleAuthButton">
        <b-icon-lock /> {{ $t('authentication.required') }}
      </b-button>
      <b-button v-if="hasFileButton" variant="primary" v-bind="fileButton.attrs" v-on="fileButton.on">
        <b-spinner v-if="loading" small />
        <b-icon-box-arrow-up-right v-else-if="fileButton.opens" />
        <b-icon-download v-else />
        {{ fileButtonText }}
      </b-button>
      <b-button v-if="hasViewerButton" variant="primary" @click="openViewer">
        <component :is="viewerPlugin.icon" class="me-1" />
        {{ viewerPlugin.text }}
      </b-button>
      <CopyButton variant="primary" :copyText="href" :title="href">
        {{ copyButtonText }}
      </CopyButton>
      <b-button v-if="hasShowButton && !requiresAuth" @click="show" variant="primary">
        <b-icon-eye class="me-1" />
        <template v-if="isThumbnail">{{ $t('assets.showThumbnail') }}</template>
        <template v-else>{{ $t('assets.showOnMap') }}</template>
      </b-button>
      <b-button v-if="hasHideButton" @click="hide" variant="primary">
        <b-icon-eye-slash class="me-1" />
        {{ $t('assets.hideFromMap') }}
      </b-button>
      <b-button v-for="action of actions" :key="action.id" variant="primary" v-bind="action.btnOptions" @click="action.onClick">
        <component v-if="action.icon" :is="action.icon" class="me-1" />
        {{ action.text }}
      </b-button>
    </b-button-group>

    <component
      :is="viewerPlugin.viewer" v-if="viewerOpened && viewerPlugin" v-model="viewerShown"
      :data="data" :plugin="viewerPlugin" @hidden="viewerOpened = false"
    />

    <b-popover
      v-if="auth.length > 1" click focus
      :id="`popover-href-${id}`" class="href-auth-methods" :target="`popover-href-${id}-btn`"
      :title="$t('authentication.chooseMethod')" teleport-to="#stac-browser" :boundary-padding="10"
    >
      <b-list-group>
        <AuthSchemeItem v-for="(method, i) in auth" :key="i" :method="method" @authenticate="startAuth" />
      </b-list-group>
    </b-popover>
  </div>
</template>


<script>
import { defineAsyncComponent } from 'vue';

import Description from './Description.vue';
import Utils from '../utils';
import { size, URI } from 'stac-js/src/utils.js';
import { mapGetters, mapState } from 'vuex';
import AssetActions from '../../assetActions.config';
import LinkActions from '../../linkActions.config';
import AuthUtils from './auth/utils';
import { browserProtocols } from 'stac-js/src/http';
import { imageMediaTypes, geojsonMediaType, svgMediaType, wozMediaTypes, zarrMediaTypes } from 'stac-js/src/mediatypes';
import { getGeoZarrSourceOptionsFromAsset, getWebMapLinks } from 'ol-stac/util.js';
import { getViewer } from '../plugins/viewers.js';
import { getMediaType } from '../mediatypes.js';

const disableDownloadTypes = [...zarrMediaTypes];
const mapTypes = imageMediaTypes.concat([geojsonMediaType]).concat(wozMediaTypes);

let i = 0;

export default {
  name: 'HrefActions',
  components: {
    AuthSchemeItem: defineAsyncComponent(() => import('./AuthSchemeItem.vue')),
    BPopover: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BPopover)),
    CopyButton: defineAsyncComponent(() => import('./CopyButton.vue')),
    Description,
  },
  inject: {
    mapSelection: { default: null }
  },
  props: {
    data: {
      type: Object,
      required: true
    },
    isAsset: {
      type: Boolean,
      default: false
    },
    vertical: {
      type: Boolean,
      default: false
    },
    size: {
      type: String,
      default: 'md',
      validator: value => ['sm', 'md', 'lg'].includes(value)
    },
    auth: {
      type: Array,
      default: () => ([])
    },
    hideViewer: {
      type: Boolean,
      default: false
    },
    hideMapButtons: {
      type: Boolean,
      default: false
    },
    hideActions: {
      type: Boolean,
      default: false
    },
    // Links also get the button to open or download the file, usually their title opens them
    fileButtonsForLinks: {
      type: Boolean,
      default: false
    },
    // Replaces the label of the button that downloads the file, e.g. in the dialog of a file viewer
    downloadLabel: {
      type: String,
      default: null
    }
  },
  data() {
    return {
      id: i++,
      tileUrlTemplate: null,
      viewerOpened: false,
      viewerShown: false
    };
  },
  computed: {
    ...mapState(['downloads', 'requestHeaders', 'buildTileUrlTemplate', 'useTileLayerAsFallback']),
    ...mapGetters(['getRequestUrl', 'isExternalUrl']),
    ...mapGetters('auth', ['isLoggedIn']),
    loading() {
      return Boolean(this.downloads[this.href]);
    },
    requiresAuth() {
      return !this.isLoggedIn && this.auth.length > 0;
    },
    tileRendererType() {
      if (this.tileUrlTemplate && !this.useTileLayerAsFallback) {
        return 'server';
      }
      else {
        return 'client';
      }
    },
    // External services can't receive header-based credentials, so the
    // external viewer actions won't work for data that requires them.
    requiresHeaderCredentials() {
      if (typeof this.data.href !== 'string') {
        return false;
      }
      return size(this.requestHeaders) > 0 && !this.isExternalUrl(this.data.getAbsoluteUrl());
    },
    actions() {
      if (this.hideActions || this.requiresAuth || this.requiresHeaderCredentials) {
        return [];
      }
      return Object.entries(this.isAsset ? AssetActions : LinkActions)
        .map(([id, plugin]) => new plugin(this.data, this, id))
        .filter(plugin => plugin.show);
    },
    canShow() {
      // We need to know the type, otherwise we don't even try to show it
      if (typeof this.data?.type !== 'string') {
        return false;
      }
      // If the tile renderer is a tile server, the buildTileUrlTemplate function decides which assets it supports
      else if (this.tileRendererType === 'server') {
        return true;
      }
      // Only http(s) links and relative links are supported
      else if (!this.isBrowserProtocol) {
        return false;
      }
      // Otherwise, all images that a browser can read are supported + GeoJSON
      else if (mapTypes.includes(this.data?.type)) {
        return true;
      }
      // Other Zarr assets can only be shown if the STAC metadata declares
      // what to render (a datacube variable or bands)
      else if (this.isAsset && zarrMediaTypes.includes(this.data?.type)) {
        try {
          const options = getGeoZarrSourceOptionsFromAsset(this.data, []);
          return Boolean(options.variable || (options.bands && options.bands.length > 0));
        } catch {
          return false;
        }
      }
      return false;
    },
    shown() {
      return Boolean(this.mapSelection?.isShown(this.data));
    },
    isWebMapLink() {
      if (this.isAsset || !this.data.getContext) {
        return false;
      }
      return getWebMapLinks(this.data.getContext())
        .some(link => link.rel === this.data.rel && link.href === this.data.href);
    },
    canShowOnMap() {
      return this.isAsset ? this.canShow : this.isWebMapLink;
    },
    hasShowButton() {
      return this.mapSelection && !this.hideMapButtons && this.canShowOnMap && !this.shown;
    },
    hasHideButton() {
      // Also for selected data sources that failed to load and have no layer
      return !this.hideMapButtons && (this.isAsset || this.isWebMapLink)
        && Boolean(this.mapSelection?.isOnMap(this.data) || this.mapSelection?.isSelected(this.data));
    },
    viewerPlugin() {
      if (!this.href || !this.isBrowserProtocol) {
        return null;
      }
      // The viewers only send GET requests
      if (typeof this.data.method === 'string' && this.data.method.toUpperCase() !== 'GET') {
        return null;
      }
      return getViewer(this.data, this, { asset: this.isAsset });
    },
    mediaType() {
      return getMediaType(this.data.type);
    },
    hasFileButton() {
      if (this.requiresAuth || this.openInViewer) {
        return false;
      }
      return this.canDownload || (this.fileButtonsForLinks && !this.isAsset && this.isBrowserProtocol);
    },
    fileButtonText() {
      return !this.fileButton.opens && this.downloadLabel ? this.downloadLabel : this.fileButton.text;
    },
    hasViewerButton() {
      return Boolean(this.viewerPlugin) && !this.requiresAuth && !this.hideViewer;
    },
    fileButton() {
      if (this.canDownload) {
        return { text: this.buttonText, opens: this.browserCanOpenFile, attrs: this.downloadProps, on: this.downloadEvents };
      }
      // Links that need headers or credentials can't be opened with a plain link
      if (this.useAltDownloadMethod) {
        const click = event => {
          event.preventDefault();
          this.altDownload();
        };
        return { text: this.$t('assets.download.generic'), opens: false, attrs: {}, on: { click } };
      }
      return { text: this.$t('open'), opens: true, attrs: { href: this.href, target: '_blank', rel: 'noopener noreferrer' }, on: {} };
    },
    openInViewer() {
      // Plain text is opened through the viewer, its dialog offers to open the whole file
      return this.hasViewerButton && this.browserCanOpenFile && this.mediaType === 'text/plain';
    },
    canDownload() {
      return this.isAsset && this.isBrowserProtocol && !disableDownloadTypes.includes(this.data?.type);
    },
    downloadEvents() {
      if (this.canDownload && this.useAltDownloadMethod) {
        return {
          click: (event) => {
            event.preventDefault();
            this.altDownload();
          }
        };
      }
      return {};
    },
    downloadProps() {
      if (this.canDownload && !this.useAltDownloadMethod) {
        const props = {
          href: this.href,
          target: '_blank',
        };
        if (!this.browserCanOpenFile) {
          props.download = Utils.assetFilename(this.data);
        }
        return props;
      }
      return {};
    },
    useAltDownloadMethod() {
      if (!this.isBrowserProtocol || !window.isSecureContext) {
        return false;
      }
      else if (typeof this.data.method === 'string' && this.data.method.toUpperCase() !== 'GET') {
        return true;
      }
      else if (size(this.data.headers) > 0 || this.requiresHeaderCredentials) {
        return true;
      }
      return false;
    },
    protocol() {
      if (typeof this.href === 'string') {
        if (this.href) {
          let match = this.href.match(/^(\w+):\/\//);
          if (match) {
            return match[1].toLowerCase();
          }
        }
      }
      return null;
    },
    isBrowserProtocol() {
      return !this.protocol || browserProtocols.includes(this.protocol);
    },
    isThumbnail() {
      if (this.isAsset) {
        return this.data.isPreview && this.data.canBrowserDisplayImage();
      }
      else {
        return this.data.rel === 'preview' && this.data.canBrowserDisplayImage();
      }
    },
    href() {
      if (typeof this.data.href !== 'string') {
        return null;
      }
      return this.getRequestUrl(this.data.getAbsoluteUrl());
    },
    from() {
      return this.protocolName(this.protocol);
    },
    browserCanOpenFile() {
      if (this.useAltDownloadMethod)  {
        return false;
      }
      // SVG files opened in the browser can run scripts, so they are downloaded instead
      if (this.data.isType(svgMediaType)) {
        return false;
      }
      if (this.data.canBrowserDisplayImage()) {
        return true;
      }
      switch(this.mediaType) {
        case 'text/html':
        case 'application/xhtml+xml':
        case 'text/plain':
        case 'application/pdf':
          return true;
      }
      return false;
    },
    buttonText() {
      if (this.browserCanOpenFile && this.isBrowserProtocol) {
        return this.$t('open');
      }
      let where = (!this.isBrowserProtocol && this.from) ? 'withSource' : 'generic';
      return this.$t(`assets.download.${where}`, {source: this.from});
    },
    copyButtonText() {
      let where = (!this.isBrowserProtocol && this.from) ? 'withSource' : 'generic';
      return this.$t(`assets.copyUrl.${where}`, {source: this.from});
    }
  },
  watch: {
    data: {
      immediate: true,
      async handler(data) {
        this.tileUrlTemplate = null;
        if (!this.isAsset || !this.buildTileUrlTemplate) {
          return;
        }
        try {
          const url = await this.buildTileUrlTemplate(data);
          // Ignore stale results if the asset changed in the meantime
          if (this.data === data) {
            this.tileUrlTemplate = url;
          }
        } catch (error) {
          console.error(error);
        }
      }
    }
  },
  methods: {
    openViewer() {
      this.viewerOpened = true;
      this.viewerShown = true;
    },
    async altDownload() {
      if (!window.isSecureContext) {
        window.location.href = this.href;
        return;
      }

      await this.$store.dispatch('altDownload', this.data);
    },
    protocolName(protocol) {
      if (typeof protocol !== 'string') {
        return '';
      }
      switch(protocol.toLowerCase()) {
        case 's3':
          try {
            const parsed = URI(this.href);
            const key = `protocol.s3.${parsed.domain()}`;
            if (this.$te(key)) {
              return this.$t(key);
            }
          } catch {
            // Fall back to the default
          }
          return this.$t('protocol.s3.default');
        case 'abfs':
        case 'abfss':
          return this.$t('protocol.azure');
        case 'gcs':
          return this.$t('protocol.gcs');
        case 'ftp':
          return this.$t('protocol.ftp');
        case 'oss':
          return this.$t('protocol.oss');
        case 'file':
          return this.$t('protocol.file');
      }
      return '';
    },
    show() {
      // Credentials are attached by the map itself (see MapMixin)
      this.mapSelection.show(this.data);
    },
    hide() {
      this.mapSelection.hide(this.data);
    },
    handleAuthButton() {
      if (this.auth.length === 1) {
        this.startAuth(this.auth[0]);
      }
    },
    async startAuth(method) {
      if (AuthUtils.isSupported(method, this.$store.state)) {
        await this.$store.dispatch('config', { authConfig: method });
        await this.$store.dispatch('auth/requestLogin');
      }
      else {
        const name = this.$t(`authentication.schemeTypes.${method.type}`, method);
        const message = this.$t('authentication.unsupportedLong', {method: name});
        this.$store.commit('showGlobalError', {
          error: new Error(message),
          message: this.$t('authentication.unsupported')
        });
      }
    }
  }
};
</script>

<style lang="scss">
#stac-browser .href-auth-methods .popover-body {
  padding: 0;
}
</style>
