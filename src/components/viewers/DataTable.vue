<template>
  <div class="data-table">
    <b-form-input v-model="query" type="search" size="sm" class="mb-2" :placeholder="filterLabel" :aria-label="filterLabel" />
    <p v-if="filtered && !complete" class="small text-body-secondary">{{ $t('fileViewer.table.filterLoaded') }}</p>
    <VirtualTable :provider="shown" :label="label" :emptyText="shownEmptyText" height="var(--data-table-height, 60vh)">
      <template v-for="name in slotNames" #[name]="slotProps" :key="name">
        <slot :name="name" v-bind="slotProps || {}" />
      </template>
    </VirtualTable>
  </div>
</template>

<script>
import { markRaw } from 'vue';
import { mapState } from 'vuex';
import VirtualTable from '../VirtualTable.vue';
import { FilteredTableProvider } from '../../tables/TableProvider.js';

// Table with a filter, the slots are passed to VirtualTable
export default {
  name: 'DataTable',
  components: {
    VirtualTable
  },
  props: {
    provider: {
      type: Object,
      required: true
    },
    label: {
      type: String,
      default: null
    },
    filterLabel: {
      type: String,
      required: true
    },
    emptyText: {
      type: String,
      default: null
    }
  },
  emits: ['filtered'],
  data() {
    return {
      query: '',
      filtered: null,
      complete: true
    };
  },
  computed: {
    shown() {
      return this.filtered || this.provider;
    },
    shownEmptyText() {
      return this.filtered ? this.$t('table.emptyFilteredText') : this.emptyText || this.$t('table.emptyText');
    },
    slotNames() {
      return Object.keys(this.$slots);
    },
    ...mapState(['uiLanguage'])
  },
  watch: {
    provider: {
      immediate: true,
      handler(provider, oldProvider) {
        oldProvider?.removeEventListener('change', this.onChange);
        provider.addEventListener('change', this.onChange);
        this.snapshot = null;
        this.onChange();
        if (oldProvider) {
          this.filter();
        }
      }
    },
    query() {
      this.filter();
    },
    // The filter matches the formatted values
    uiLanguage() {
      if (this.filtered) {
        this.filter();
      }
    }
  },
  beforeUnmount() {
    this.provider.removeEventListener('change', this.onChange);
    this.filtered?.close();
  },
  methods: {
    onChange() {
      const { columns, rowCount, complete } = this.provider;
      this.complete = complete;
      // The rows are filtered again if the provider loaded more rows or replaced them
      if (this.snapshot && (this.snapshot.columns !== columns || this.snapshot.rowCount !== rowCount)) {
        this.filter();
      }
      this.snapshot = { columns, rowCount };
    },
    filter() {
      this.filtered?.close();
      if (!this.query.trim()) {
        if (this.filtered) {
          this.filtered = null;
          this.$emit('filtered', null);
        }
        return;
      }
      const filtered = markRaw(new FilteredTableProvider(this.provider, this.query));
      filtered.addEventListener('change', () => {
        if (this.filtered === filtered) {
          this.$emit('filtered', filtered.rows);
        }
      });
      this.filtered = filtered;
      filtered.open().catch(error => {
        if (error?.name !== 'AbortError') {
          console.error(error);
        }
      });
    }
  }
};
</script>

<style lang="scss" scoped>
// Uses the height of the maximized dialog
.modal-fullscreen .data-table {
  --data-table-height: calc(100vh - 17rem);
}
</style>
