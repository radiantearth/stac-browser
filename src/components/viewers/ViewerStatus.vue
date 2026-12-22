<template>
  <div class="viewer-status">
    <p v-if="loading" class="text-body-secondary">
      <b-spinner small class="me-1" /> {{ $t('loading') }}
    </p>
    <b-alert v-if="error" variant="danger" show>
      {{ error }}
      {{ $t('fileViewer.fallback') }}
    </b-alert>
    <b-alert v-else-if="truncated" variant="info" show>
      <i18n-t v-if="total" keypath="fileViewer.truncatedOf" scope="global" tag="span">
        <template #size><span v-html="formattedSize" /></template>
        <template #total><span v-html="formattedTotal" /></template>
      </i18n-t>
      <i18n-t v-else keypath="fileViewer.truncated" scope="global" tag="span">
        <template #size><span v-html="formattedSize" /></template>
      </i18n-t>
      {{ $t('fileViewer.fallback') }}
    </b-alert>
  </div>
</template>

<script>
import { formatFileSize } from '@radiantearth/stac-fields/formatters';
import StacFieldsMixin from '../StacFieldsMixin';

export default {
  name: 'ViewerStatus',
  mixins: [
    StacFieldsMixin({ formatFileSize })
  ],
  props: {
    loading: {
      type: Boolean,
      default: false
    },
    error: {
      type: String,
      default: null
    },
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
    }
  },
  computed: {
    formattedSize() {
      return this.formatFileSize(this.size);
    },
    formattedTotal() {
      return this.formatFileSize(this.total);
    }
  }
};
</script>
