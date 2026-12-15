<template>
  <b-row :data-field="field">
    <b-col :md="showTable ? 12 : 3" class="label" :title="field">
      <span v-html="label" />
    </b-col>
    <b-col v-if="showTable" md="12" class="value mt-2">
      <MetadataTable v-bind="$props" />
    </b-col>
    <b-col v-else md="9" class="value">
      <Histogram v-if="isHistogram(field, value)" :data="value" />
      <div v-else v-html="formatted" />
    </b-col>
  </b-row>
</template>

<script>
import EntryMixin from './EntryMixin';
import { size } from 'stac-js/src/utils.js';
import { defineAsyncComponent } from 'vue';

const FORCE_TABLE = [
  'languages',
  'eo:bands',
  'raster:bands',
  'bands',
  'mlm:input',
  'mlm:output'
];

export default {
  name: "MetadataEntry",
  components: {
    Histogram: defineAsyncComponent(() => import('./Histogram.vue')),
    MetadataTable: defineAsyncComponent(() => import('./MetadataTable.vue'))
  },
  mixins: [
    EntryMixin
  ],
  computed: {
    showTable() {
      return FORCE_TABLE.includes(this.field) || this.itemOrder.length > 0 && size(this.value) >= 3;
    }
  }
};
</script>
