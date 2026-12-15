<template>
  <ul v-if="groups.length > 0" class="asset-schemes list-unstyled small">
    <li v-for="group in groups" :key="group.field">
      <span class="label">{{ group.label }}:</span>
      <template v-for="(name, i) in group.names" :key="i">
        <template v-if="i > 0">, </template>
        <a href="#" @click.prevent="scrollToSchemes(group.field)">{{ name }}</a>
      </template>
    </li>
  </ul>
</template>

<script>
import { isObject, size } from 'stac-js/src/utils.js';
import { STACReference } from 'stac-js';
import AuthUtils from './auth/utils';
import Utils from '../utils';
import { translateFields } from '../i18n';

export default {
  name: 'AssetSchemes',
  props: {
    asset: {
      type: Object,
      required: true
    }
  },
  computed: {
    authNames() {
      return AuthUtils.resolveAuthEntries(this.asset).map(({ key, scheme }) => AuthUtils.getSchemeName(scheme, key));
    },
    storageNames() {
      if (!(this.asset instanceof STACReference)) {
        return [];
      }
      const refs = this.asset.getMetadata('storage:refs');
      const schemes = this.asset.getMetadata('storage:schemes');
      if (!Array.isArray(refs) || size(schemes) === 0) {
        return [];
      }
      return refs
        .filter(ref => isObject(schemes[ref]))
        .map(ref => schemes[ref].title || ref);
    },
    groups() {
      const groups = [];
      if (this.authNames.length > 0) {
        groups.push({ field: 'auth:schemes', label: translateFields('Authentication'), names: this.authNames });
      }
      if (this.storageNames.length > 0) {
        groups.push({ field: 'storage:schemes', label: translateFields('Cloud Storage'), names: this.storageNames });
      }
      return groups;
    }
  },
  methods: {
    // The schemes are listed once in the metadata of the item or collection, not in the metadata of the assets
    scrollToSchemes(field) {
      const entries = this.$el.getRootNode().querySelectorAll(`[data-field="${field}"]`);
      const target = Array.from(entries).find(el => !el.closest('.asset-alternative'));
      Utils.scrollTo(target?.closest('.metadata-card') || target);
    }
  }
};
</script>

<style lang="scss" scoped>
.asset-schemes {
  .label {
    font-weight: 600;
  }
}
</style>
