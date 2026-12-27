<template>
  <FormModal
    id="stac-browser-auth-modal" v-model="shown" :title="$t('authentication.title')"
    :focus="`#${formId} input`" teleport-to="#stac-browser" @hidden="$emit('reset')"
  >
    <b-form :id="formId" @submit.stop.prevent="$emit('submit')" @reset.prevent="$emit('reset')">
      <p>{{ $t('authentication.description') }}</p>
      <Description v-if="promptText" :description="promptText" />
      <slot />
    </b-form>
    <template #footer>
      <b-button type="submit" variant="primary" :form="formId">{{ $t('submit') }}</b-button>
      <b-button type="reset" variant="secondary" :form="formId">{{ $t('cancel') }}</b-button>
    </template>
  </FormModal>
</template>

<script>
import Description from '../Description.vue';
import FormModal from '../FormModal.vue';

export default {
  name: 'AuthModal',
  components: {
    Description,
    FormModal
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
      formId: 'stac-browser-auth-form',
      shown: true
    };
  },
  computed: {
    promptText() {
      return this.description || this.$t('authConfig.description');
    }
  }
};
</script>
