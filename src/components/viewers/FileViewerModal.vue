<template>
  <b-modal
    :model-value="modelValue" size="xl" scrollable teleport-to="#stac-browser"
    :title="title" class="file-viewer-modal"
    @update:model-value="$emit('update:modelValue', $event)" @hidden="$emit('hidden')"
  >
    <div class="viewer-status">
      <p v-if="loading" class="text-body-secondary">
        <b-spinner small class="me-1" /> {{ $t('loading') }}
      </p>
      <b-alert v-if="error" variant="danger" visible>
        {{ error }}
        {{ $t('fileViewer.fallback') }}
      </b-alert>
      <b-alert v-else-if="truncated || notes.length > 0" variant="info" visible>
        <template v-if="truncated">
          <i18n-t v-if="total" keypath="fileViewer.truncatedOf" scope="global" tag="span">
            <template #size><span v-html="formattedSize" /></template>
            <template #total><span v-html="formattedTotal" /></template>
          </i18n-t>
          <i18n-t v-else keypath="fileViewer.truncated" scope="global" tag="span">
            <template #size><span v-html="formattedSize" /></template>
          </i18n-t>
        </template>
        <span v-for="note in notes" :key="note">{{ note }} </span>
        {{ $t('fileViewer.fallback') }}
      </b-alert>
    </div>
    <p v-if="empty" class="file-viewer-empty fst-italic text-body-secondary mb-0">{{ $t('fileViewer.empty') }}</p>
    <div class="file-viewer-content" :style="contentStyle">
      <slot />
    </div>
    <template #footer="{ close }">
      <div class="file-viewer-actions me-auto">
        <slot name="actions" />
      </div>
      <b-button v-if="download" variant="primary" v-bind="download.attrs" v-on="download.on">
        <b-icon-box-arrow-up-right v-if="download.opens" />
        <b-icon-download v-else />
        {{ downloadText }}
      </b-button>
      <b-button variant="secondary" @click="close()">{{ $t('close') }}</b-button>
    </template>
  </b-modal>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import { formatFileSize } from '@radiantearth/stac-fields/formatters';
import StacFieldsMixin from '../StacFieldsMixin';

// The dialog of all viewers, which use it as root element, see docs/file-viewers.md
export default {
  name: 'FileViewerModal',
  components: {
    BModal: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BModal))
  },
  mixins: [
    StacFieldsMixin({ formatFileSize })
  ],
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    title: {
      type: String,
      required: true
    },
    loading: {
      type: Boolean,
      default: false
    },
    error: {
      type: String,
      default: null
    },
    // Whether only the first `size` bytes of the file (`total` bytes if known) are shown
    truncated: {
      type: Boolean,
      default: false
    },
    size: {
      type: Number,
      default: 0
    },
    total: {
      type: Number,
      default: null
    },
    // Further notes about data that isn't shown, e.g. cut off columns
    notes: {
      type: Array,
      default: () => []
    },
    empty: {
      type: Boolean,
      default: false
    },
    // The button to download or open the whole file: `{ text, opens, attrs, on }`, passed through by the viewer
    download: {
      type: Object,
      default: null
    },
    // Label of the download button set by the viewer, e.g. if the viewer also downloads parts of the file
    downloadLabel: {
      type: String,
      default: null
    }
  },
  emits: ['update:modelValue', 'hidden'],
  computed: {
    formattedSize() {
      return this.formatFileSize(this.size);
    },
    formattedTotal() {
      return this.formatFileSize(this.total);
    },
    downloadText() {
      return !this.download.opens && this.downloadLabel ? this.downloadLabel : this.download.text;
    },
    // The note for the end of truncated content, viewers show it with `content: var(--file-viewer-truncated)`
    contentStyle() {
      if (!this.truncated) {
        return null;
      }
      return { '--file-viewer-truncated': JSON.stringify(`… ${this.$t('fileViewer.truncatedEnd')}`) };
    }
  }
};
</script>
