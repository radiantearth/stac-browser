<template>
  <b-alert variant="danger" visible @close="$emit('close')" :dismissible="dismissible">
    <p class="message">{{ message || $t('errors.default') }}</p>
    <dl class="error" v-if="cause">
      <dt>{{ $t('errors.labels.cause') }}</dt>
      <dd>{{ cause }}</dd>
    </dl>
    <dl class="description" v-if="description">
      <dt>{{ $t('errors.labels.reason') }}</dt>
      <dd>{{ description }}</dd>
    </dl>
    <dl class="id" v-if="id">
      <dt>{{ $t('errors.labels.code') }}</dt>
      <dd><code>{{ id }}</code></dd>
    </dl>
    <dl class="url" v-if="url">
      <dt>{{ $t('errors.labels.requestURL') }}</dt>
      <dd><code>{{ url }}</code></dd>
    </dl>
  </b-alert>
</template>

<script>
import { defineComponent } from 'vue';
import { getErrorMessage } from '../store/utils';

export default defineComponent({
  name: 'ErrorAlert',
  props: {
    message: {
      type: String,
      default: null
    },
    description: {
      type: String,
      default: ''
    },
    error: {
      type: [Object, Error],
      default: null
    },
    id: {
      type: [String, Number],
      default: null
    },
    url: {
      type: String,
      default: ''
    },
    dismissible: {
      type: Boolean,
      default: false
    }
  },
  emits: ['close'],
  computed: {
    cause() {
      if (this.error instanceof Error) {
        // E.g. the description of a STAC API error response instead of the HTTP status code
        return getErrorMessage(this.error);
      }
      return this.error?.message || null;
    }
  }
});
</script>

<style lang="scss" scoped>
.alert {
  margin-bottom: 0;
}
.message {
  font-weight: bold;

  &:last-child {
    margin-bottom: 0;
  }
}
dl {
  font-size: 0.9em;
}
</style>
