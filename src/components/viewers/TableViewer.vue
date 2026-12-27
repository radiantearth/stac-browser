<template>
  <FileViewerModal
    :data="data" :title="title" :loading="loading" :error="error"
    :empty="emptyFile"
    :truncated="truncatedBytes" :notes="notes" :size="bytesRead" :total="source.size"
  >
    <template v-if="provider && !error && !emptyFile">
      <div class="d-flex flex-wrap align-items-center gap-3 mb-2">
        <label v-if="sheets.length > 1" class="d-flex align-items-center gap-2 mb-0">
          {{ $t('fileViewer.table.sheet') }}
          <select class="form-select form-select-sm w-auto" :value="sheetIndex" @change="selectSheet(Number($event.target.value))">
            <option v-for="(sheet, i) in sheets" :key="i" :value="i">{{ sheet.name }}</option>
          </select>
        </label>
        <b-form-checkbox v-if="hasHeader !== null && !empty" :model-value="hasHeader" @update:model-value="setHeader">
          {{ $t('fileViewer.table.header') }}
        </b-form-checkbox>
        <label v-for="option in options" :key="option.id" class="d-flex align-items-center gap-2 mb-0">
          {{ $t(`fileViewer.table.options.${option.id}.label`) }}
          <select class="form-select form-select-sm w-auto" :value="option.value" @change="setOption(option.id, $event.target.value)">
            <option v-for="item in option.values" :key="item.label" :value="item.value">
              {{ $t(`fileViewer.table.options.${option.id}.${item.label}`) }}<template v-if="item.value.trim()">: {{ item.value }}</template>
            </option>
          </select>
        </label>
      </div>
      <p v-if="empty" class="fst-italic text-body-secondary mb-0">{{ $t('fileViewer.table.emptySheet') }}</p>
      <DataTable v-else :provider="provider" :label="filename" :filterLabel="$t('filter')" :emptyText="$t('fileViewer.empty')" />
    </template>
  </FileViewerModal>
</template>

<script>
import { markRaw } from 'vue';
import FileViewerModal from './FileViewerModal.vue';
import ViewerMixin from './ViewerMixin';
import DataTable from './DataTable.vue';
import { readBlob } from '../../io/stream.js';

export default {
  name: 'TableViewer',
  components: {
    DataTable,
    FileViewerModal
  },
  mixins: [
    ViewerMixin
  ],
  data() {
    return {
      sheets: [],
      sheetIndex: 0,
      options: [],
      provider: null,
      hasHeader: null,
      empty: false,
      truncatedBytes: false,
      truncatedRows: false,
      truncatedFields: false,
      truncatedColumns: false,
      bytesRead: 0
    };
  },
  computed: {
    // Workbooks with other sheets keep the sheet selection
    emptyFile() {
      return this.empty && this.sheets.length <= 1;
    },
    notes() {
      const notes = [];
      if (this.truncatedRows) {
        notes.push(this.$t('fileViewer.table.truncatedRows', { count: this.$n(this.limits.maxCells) }));
      }
      if (this.truncatedColumns) {
        notes.push(this.$t('fileViewer.table.truncatedColumns', { count: this.limits.maxColumns }));
      }
      if (this.truncatedFields) {
        notes.push(this.$t('fileViewer.table.truncatedFields'));
      }
      return notes;
    }
  },
  created() {
    this.run(async signal => {
      const reader = await this.createReader();
      await this.open(signal, reader.wholeFile ? await this.loadWholeFile(signal) : null);
    });
  },
  beforeUnmount() {
    this.provider?.removeEventListener('change', this.sync);
  },
  methods: {
    async loadWholeFile(signal) {
      const size = await this.source.getSize(signal);
      const maxBytes = this.limits.maxWholeFileBytes;
      if (size !== null && size > maxBytes) {
        throw Object.assign(new Error(`The file is larger than ${maxBytes} bytes`), { code: 'tooLarge' });
      }
      // Files of unknown size are loaded up to the limit
      return readBlob(await this.source.stream(signal), { maxBytes });
    },
    async open(signal, blob = null) {
      this.sheets = await this.reader.open({ signal, blob });
      this.selectSheet(0);
    },
    selectSheet(index) {
      this.sheetIndex = index;
      this.setProvider(this.reader.getSheet(index));
    },
    setProvider(provider) {
      this.provider?.removeEventListener('change', this.sync);
      this.provider = provider ? markRaw(provider) : null;
      this.options = this.reader.options.map(option => ({ ...option }));
      if (provider) {
        provider.addEventListener('change', this.sync);
        this.sync();
      }
    },
    sync() {
      const provider = this.provider;
      this.hasHeader = typeof provider.hasHeader === 'boolean' ? provider.hasHeader : null;
      this.bytesRead = provider.bytesRead || 0;
      this.empty = Boolean(provider.complete) && provider.columns.length === 0 && provider.rowCount === 0;
      this.truncatedBytes = Boolean(provider.truncatedBytes);
      // Limited by the cells, not by the bytes
      this.truncatedRows = Boolean(provider.truncated) && !this.truncatedBytes;
      this.truncatedFields = Boolean(provider.truncatedFields);
      this.truncatedColumns = Boolean(provider.truncatedColumns);
      if (provider.error && !this.error) {
        this.getErrorMessage(provider.error).then(message => {
          this.error = message;
        });
      }
    },
    setHeader(value) {
      this.provider.setHeader(value);
    },
    setOption(id, value) {
      this.setProvider(null);
      this.run(async signal => {
        await this.reader.setOption(id, value, signal);
        this.selectSheet(this.sheetIndex);
      });
    }
  }
};
</script>
