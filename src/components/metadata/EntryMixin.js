import { isObject } from 'stac-js/src/utils.js';

export default {
  props: {
    field: {
      type: String,
      required: true
    },
    label: {
      type: String,
      required: true
    },
    value: {},
    formatted: {
      type: String
    },
    spec: {
      type: Object,
      required: true
    },
    itemOrder: {},
    items: {}
  },
  methods: {
    isHistogram(key, value) {
      return key === 'raster:histogram' && isObject(value) && Array.isArray(value.buckets);
    }
  }
};