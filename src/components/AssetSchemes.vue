<template>
  <ul v-if="groups.length > 0" class="asset-schemes list-unstyled small">
    <li v-for="group in groups" :key="group.type">
      <span class="label">{{ group.label }}:</span>
      <span v-for="(entry, i) in group.entries" :key="entry.key" class="scheme-entry">
        <a :id="`${id}-${group.type}-${i}`" href="#" role="button" class="scheme" @click.prevent>{{ entry.name }}</a><b-popover
          :target="`${id}-${group.type}-${i}`" click :title="entry.name"
          :model-value="open === `${group.type}-${i}`" @update:model-value="value => setOpen(`${group.type}-${i}`, value)"
          teleport-to="#stac-browser" :boundary-padding="10" class="scheme-details"
        >
          <div v-if="entry.description" v-html="entry.description" />
          <dl v-if="entry.details.length > 0" class="mb-0">
            <template v-for="row in entry.details" :key="row.key">
              <dt v-html="row.label" />
              <dd v-if="row.text">{{ row.text }}</dd>
              <dd v-else v-html="row.value" />
            </template>
          </dl>
        </b-popover>
      </span>
    </li>
  </ul>
</template>

<script>
import { defineAsyncComponent } from 'vue';
import { format, label, Registry } from '@radiantearth/stac-fields';
import { hasText, isObject, size } from 'stac-js/src/utils.js';
import { STACReference } from 'stac-js';
import AuthUtils from './auth/utils';
import { translateFields } from '../i18n';

let i = 0;

const AUTH_DETAILS = ['in', 'name', 'openIdConnectUrl'];
const STORAGE_DETAILS = ['type', 'platform', 'region', 'requester_pays'];

export default {
  name: 'AssetSchemes',
  components: {
    BPopover: defineAsyncComponent(() => import('bootstrap-vue-next').then(m => m.BPopover))
  },
  props: {
    asset: {
      type: Object,
      required: true
    }
  },
  data() {
    return {
      id: `asset-schemes-${i++}`,
      // Only one popover is open at a time
      open: null
    };
  },
  computed: {
    authEntries() {
      return AuthUtils.resolveAuthEntries(this.asset)
        .map(({ key, scheme }) => {
          const entry = this.createEntry('auth:schemes', key, scheme, AuthUtils.getSchemeName(scheme, key), AUTH_DETAILS);
          const specs = Registry.getSpecification('auth:schemes')?.items || {};
          entry.details.unshift({ key: 'type', label: label('type', specs.type), text: AuthUtils.getTypeLabel(scheme) });
          return entry;
        });
    },
    storageEntries() {
      if (!(this.asset instanceof STACReference)) {
        return [];
      }
      const refs = this.asset.getMetadata('storage:refs');
      const schemes = this.asset.getMetadata('storage:schemes');
      if (!Array.isArray(refs) || size(schemes) === 0) {
        return [];
      }
      return refs
        .filter(key => isObject(schemes[key]))
        .map(key => this.createEntry('storage:schemes', key, schemes[key], schemes[key].title || key, STORAGE_DETAILS));
    },
    groups() {
      const groups = [];
      if (this.authEntries.length > 0) {
        groups.push({ type: 'auth', label: translateFields('Authentication'), entries: this.authEntries });
      }
      if (this.storageEntries.length > 0) {
        groups.push({ type: 'storage', label: translateFields('Cloud Storage'), entries: this.storageEntries });
      }
      return groups;
    }
  },
  mounted() {
    document.addEventListener('keydown', this.closeOnEscape);
  },
  beforeUnmount() {
    document.removeEventListener('keydown', this.closeOnEscape);
  },
  methods: {
    setOpen(key, value) {
      if (value) {
        this.open = key;
      }
      else if (this.open === key) {
        this.open = null;
      }
    },
    closeOnEscape(event) {
      if (event.key === 'Escape' && this.open !== null) {
        this.open = null;
      }
    },
    // Uses the labels and formatting of stac-fields for the given fields of the scheme
    createEntry(field, key, scheme, name, detailKeys) {
      const specs = Registry.getSpecification(field)?.items || {};
      const context = typeof this.asset.getContext === 'function' ? this.asset.getContext() : null;
      const formatValue = k => format(scheme[k], k, context, scheme, specs[k]);
      return {
        key,
        name,
        description: hasText(scheme.description) ? formatValue('description') : null,
        details: detailKeys
          .filter(k => typeof scheme[k] !== 'undefined' && scheme[k] !== null && scheme[k] !== '')
          .map(k => ({ key: k, label: label(k, specs[k]), value: formatValue(k) }))
      };
    }
  }
};
</script>

<style lang="scss" scoped>
.asset-schemes {
  .label {
    font-weight: 600;
  }
  .scheme-entry:not(:last-child)::after {
    content: ", ";
  }
}
</style>

<style lang="scss">
#stac-browser .scheme-details {
  dt {
    font-weight: 600;
  }
  dd:last-child {
    margin-bottom: 0;
  }
}
</style>
