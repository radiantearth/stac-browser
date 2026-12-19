<template>
  <b-modal
    :model-value="modelValue" size="xl" scrollable teleport-to="#stac-browser"
    :title="title" class="file-viewer-modal" @update:model-value="$emit('update:modelValue', $event)"
  >
    <component :is="viewerComponent" v-if="modelValue && viewerComponent" :source="source" :plugin="plugin" :filename="filename" :actionsTarget="`#${actionsId}`" />
    <template #footer="{ close }">
      <div :id="actionsId" class="file-viewer-actions me-auto" />
      <slot name="actions" />
      <b-button variant="secondary" @click="close()">{{ $t('close') }}</b-button>
    </template>
  </b-modal>
</template>

<script>
import { defineAsyncComponent, markRaw } from 'vue';
import Utils from '../../utils';
import { FileSource } from '../../viewers/source.js';
import { getViewerComponent } from '../../viewers/index.js';

let id = 0;

export default {
  name: 'FileViewerModal',
  components: {
    BModal: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BModal))
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    data: {
      type: Object,
      required: true
    },
    plugin: {
      type: Object,
      required: true
    }
  },
  emits: ['update:modelValue'],
  data() {
    return {
      actionsId: `file-viewer-actions-${id++}`
    };
  },
  computed: {
    filename() {
      return Utils.assetFilename(this.data);
    },
    title() {
      return this.data.title || this.filename;
    },
    viewerComponent() {
      return markRaw(defineAsyncComponent(getViewerComponent(this.plugin)));
    },
    source() {
      // A new source for each opening, as it caches the size
      return this.modelValue ? markRaw(new FileSource(this.$store, this.data)) : null;
    }
  }
};
</script>
