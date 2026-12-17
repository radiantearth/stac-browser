<template>
  <div class="stac-geoparquet-info">
    <Url id="stacGeoParquetUrl" :url="source" :label="$t('source.locatedInStacGeoParquet')" />
    <Loading v-if="info === null && !error" />
    <ErrorAlert v-else-if="error" :error="error" />
    <dl v-else>
      <template v-if="format">
        <dt>{{ translateFields('Format') }}</dt>
        <dd>{{ format }}</dd>
      </template>
      <template v-if="count !== null">
        <dt>{{ countLabel }}</dt>
        <dd>{{ formatNumber(count) }}</dd>
      </template>
      <template v-for="file in info.files" :key="file.url">
        <template v-if="info.fileCount > 1">
          <dt>{{ translateFields('File') }}</dt>
          <dd><code>{{ file.url }}</code></dd>
        </template>
        <dt>{{ translateFields('Size') }}</dt>
        <dd v-html="formatFileSize(file.size)" />
        <dt>{{ $t('stacGeoParquet.info.rowGroups') }}</dt>
        <dd>{{ formatNumber(file.rowGroups) }}</dd>
        <template v-if="file.compression.length > 0">
          <dt>{{ $t('stacGeoParquet.info.compression') }}</dt>
          <dd>{{ file.compression.join(', ') }}</dd>
        </template>
        <template v-if="file.createdBy">
          <dt>{{ translateFields('Software') }}</dt>
          <dd>{{ file.createdBy }}</dd>
        </template>
      </template>
      <template v-if="info.geometry">
        <dt>{{ translateFields('Geometry Types') }}</dt>
        <dd>{{ geometryTypes }}</dd>
        <template v-if="info.geometry.crs">
          <dt>{{ translateFields('Coordinate Reference System') }}</dt>
          <dd>{{ info.geometry.crs }}</dd>
        </template>
      </template>
      <dt>{{ translateFields('Columns') }} <b-badge pill variant="secondary" class="ms-1">{{ info.columns.length }}</b-badge></dt>
      <dd class="columns">{{ info.columns.join(', ') }}</dd>
    </dl>
  </div>
</template>

<script>
import { defineComponent } from 'vue';
import { mapState } from 'vuex';
import { Formatters } from '@radiantearth/stac-fields';
import ErrorAlert from './ErrorAlert.vue';
import Loading from './Loading.vue';
import Url from './Url.vue';
import { translateFields } from '../i18n';
import { stacGeoParquetConfig } from '../store/utils';
import { splitVirtualUrl } from '../stac-geoparquet/url.js';

export default defineComponent({
  name: 'StacGeoParquetInfo',
  components: {
    ErrorAlert,
    Loading,
    Url
  },
  props: {
    url: {
      type: String,
      required: true
    }
  },
  data() {
    return {
      info: null,
      error: null
    };
  },
  computed: {
    ...mapState(['uiLanguage']),
    source() {
      return splitVirtualUrl(this.url)?.source || this.url;
    },
    format() {
      const { stacGeoParquet, geoParquet } = this.info.versions;
      const parts = [];
      if (stacGeoParquet) {
        parts.push(`stac-geoparquet ${stacGeoParquet}`);
      }
      if (geoParquet) {
        parts.push(`GeoParquet ${geoParquet}`);
      }
      return parts.join(', ');
    },
    count() {
      if (this.info.kind === 'collections') {
        return this.info.collections;
      }
      // Files are opened when they are needed, the total is only known if all are open
      if (this.info.files.length < this.info.fileCount) {
        return null;
      }
      return this.info.files.reduce((sum, f) => sum + f.rows, 0);
    },
    countLabel() {
      return this.info.kind === 'collections' ? this.$t('stacCollection', 2) : this.$t('stacItem', 2);
    },
    geometryTypes() {
      const types = this.info.geometry.types.join(', ');
      const encoding = this.info.geometry.encoding;
      return encoding ? `${types} (${encoding})` : types;
    }
  },
  watch: {
    source: {
      immediate: true,
      async handler(source) {
        this.info = null;
        this.error = null;
        try {
          const client = await import('../stac-geoparquet/client.js');
          client.connect(stacGeoParquetConfig(this.$store));
          const info = await client.describe(source);
          if (source === this.source) {
            this.info = info;
          }
        } catch (error) {
          if (source === this.source) {
            this.error = error;
          }
        }
      }
    }
  },
  methods: {
    translateFields,
    formatFileSize(value) {
      return Formatters.formatFileSize(value);
    },
    formatNumber(value) {
      return new Intl.NumberFormat(this.uiLanguage || undefined).format(value);
    }
  }
});
</script>

<style lang="scss">
#stac-browser .stac-geoparquet-info {
  dl {
    margin-top: var(--sb-block-gap);
  }
  dd.columns {
    overflow-wrap: anywhere;
  }
}
</style>
