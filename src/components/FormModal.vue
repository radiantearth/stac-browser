<template>
  <b-modal v-bind="$attrs" :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)" @show="initialValues.clear()" @hide="onHide">
    <div @focusin="rememberValue" @pointerdown="rememberValue">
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
import { defineAsyncComponent, markRaw } from 'vue';

// Escape and clicks outside can happen by accident, so they ask before entered values are discarded
const ACCIDENTAL_TRIGGERS = ['backdrop', 'esc'];

const valueOf = field => (field.type === 'checkbox' || field.type === 'radio' ? field.checked : field.value);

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
      // Noted on the first focus or click of a field (Safari doesn't focus checkboxes), also during the opening animation
      initialValues: markRaw(new Map()),
      confirmDiscard: false
    };
  },
  computed: {
    slotNames() {
      return Object.keys(this.$slots).filter(name => name !== 'default');
    }
  },
  methods: {
    rememberValue(event) {
      const field = event.target;
      if (field.matches?.('input, select, textarea') && !this.initialValues.has(field)) {
        this.initialValues.set(field, valueOf(field));
      }
    },
    hasChanges() {
      return [...this.initialValues].some(([field, value]) => field.isConnected && valueOf(field) !== value);
    },
    onHide(event) {
      if (ACCIDENTAL_TRIGGERS.includes(event.trigger) && this.hasChanges()) {
        event.preventDefault();
        this.confirmDiscard = true;
      }
    },
    discard() {
      this.confirmDiscard = false;
      this.$emit('update:modelValue', false);
    }
  }
};
</script>
