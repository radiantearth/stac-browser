<template>
  <b-modal
    id="stac-browser-auth-modal" :model-value="true" :title="$t('authentication.title')"
    :focus="`#${formId} input`" teleport-to="#stac-browser" no-close-on-backdrop
    @close="$emit('reset')" @esc="$emit('reset')"
  >
    <b-form :id="formId" @submit.stop.prevent="$emit('submit')" @reset.prevent="$emit('reset')">
      <p>{{ $t('authentication.description') }}</p>
      <Description :description="description || $t('authConfig.description')" />
      <slot />
    </b-form>
    <template #footer>
      <b-button type="submit" variant="primary" :form="formId">{{ $t('submit') }}</b-button>
      <b-button type="reset" variant="secondary" :form="formId">{{ $t('cancel') }}</b-button>
    </template>
  </b-modal>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import Description from '../Description.vue';

export default {
  name: 'AuthModal',
  components: {
    BModal: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BModal)),
    Description
  },
  props: {
    description: {
      type: String,
      default: null
    }
  },
  emits: ['submit', 'reset'],
  data() {
    return {
      formId: 'stac-browser-auth-form'
    };
  }
};
</script>
