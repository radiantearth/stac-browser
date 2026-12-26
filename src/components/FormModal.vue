<template>
  <b-modal v-bind="$attrs" :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)" @show="changed = false" @hide="onHide">
    <div @input="changed = true" @change="changed = true">
      <slot />
    </div>
    <template v-for="name in slotNames" #[name]="slotProps" :key="name">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </b-modal>
  <ConfirmModal
    v-model="confirmDiscard" :title="$t('manage.unsavedChangesTitle')" :confirmLabel="$t('manage.leave')"
    :cancelLabel="$t('manage.stay')" teleport-to="#stac-browser" @confirm="discard"
  >
    <p>{{ $t('manage.unsavedChanges') }}</p>
    <p>{{ $t('manage.confirmLeaveDialog') }}</p>
  </ConfirmModal>
</template>

<script>
import { defineAsyncComponent } from 'vue';

// Escape and clicks outside can happen by accident, so they ask before entered values are discarded
const ACCIDENTAL_TRIGGERS = ['backdrop', 'esc'];

export default {
  name: 'FormModal',
  components: {
    BModal: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BModal)),
    ConfirmModal: defineAsyncComponent(() => import('./ConfirmModal.vue'))
  },
  inheritAttrs: false,
  props: {
    modelValue: {
      type: Boolean,
      default: false
    }
  },
  emits: ['update:modelValue'],
  data() {
    return {
      changed: false,
      confirmDiscard: false
    };
  },
  computed: {
    slotNames() {
      return Object.keys(this.$slots).filter(name => name !== 'default');
    }
  },
  methods: {
    onHide(event) {
      if (this.changed && ACCIDENTAL_TRIGGERS.includes(event.trigger)) {
        event.preventDefault();
        this.confirmDiscard = true;
      }
    },
    discard() {
      this.changed = false;
      this.confirmDiscard = false;
      this.$emit('update:modelValue', false);
    }
  }
};
</script>
