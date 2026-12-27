<template>
  <FileViewerModal
    :data="data" :title="title" :loading="loading" :error="error"
    :downloadLabel="$t('fileViewer.downloadWhole')"
    :truncated="truncated" :size="bytes" :total="source.size"
  >
    <template v-if="entries">
      <p class="small text-body-secondary">
        <i18n-t keypath="fileViewer.archive.summary" scope="global" :plural="fileCount">
          <template #count>{{ $n(fileCount) }}</template>
          <template #size><span v-html="formattedTotalSize" /></template>
        </i18n-t>
        <template v-if="comment"> &middot; {{ comment }}</template>
      </p>

      <p v-if="canSelect && !canSave" class="small text-body-secondary">{{ $t('fileViewer.archive.insecureContext') }}</p>

      <DataTable :provider="provider" :label="filename" :filterLabel="$t('filter')" @filtered="setFiltered">
        <template v-if="canSelect" #prefixHeader>
          <input
            v-if="canBundle" type="checkbox" class="form-check-input" :checked="allSelected"
            :indeterminate.prop="someSelected"
            :disabled="selectableListed.length === 0" :aria-label="$t('selectAll')" @change="toggleAll"
          >
        </template>
        <template v-if="canSelect" #prefix="{ cells }">
          <input
            :id="`archive-entry-${uid}-${cells.entry.index}`" type="checkbox" class="form-check-input" :aria-label="cells.entry.name"
            :checked="isSelected(cells.entry)" :disabled="!isSelectable(cells.entry)" @change="toggle(cells.entry)"
          >
        </template>
        <template #cell="{ value, column, cells, text }">
          <span v-if="column.id === 'name'" class="entry">
            <b-icon-folder v-if="cells.entry.isDirectory" class="me-1 flex-shrink-0" />
            <b-icon-file-earmark-lock v-else-if="cells.entry.encrypted" class="me-1 flex-shrink-0" role="img" :aria-label="$t('encrypted')" :title="$t('encrypted')" />
            <b-icon-file-earmark v-else class="me-1 flex-shrink-0" />
            <label :for="`archive-entry-${uid}-${cells.entry.index}`" dir="rtl"><bdi>{{ cells.entry.name }}</bdi></label>
          </span>
          <span v-else-if="(column.id === 'size' || column.id === 'compressedSize') && value !== null" v-html="formatFileSize(value)" />
          <template v-else>{{ text }}</template>
        </template>
      </DataTable>

      <div v-if="download" class="mt-2">
        <p class="small mb-1">
          {{ $t('downloading', { file: download.filename }) }}
          <span v-html="formattedLoaded" />
          <template v-if="download.total"> / <span v-html="formattedDownloadTotal" /></template>
        </p>
        <b-progress
          :value="progressValue" :max="progressMax" :striped="!download.total" :animated="!download.total"
          :aria-label="$t('downloading', { file: download.filename })"
        />
        <b-button variant="secondary" size="sm" class="mt-2" @click="download.controller.abort()">{{ $t('cancel') }}</b-button>
      </div>
      <b-alert v-if="downloadError" variant="danger" class="mt-2" visible>{{ downloadError }}</b-alert>
    </template>
    <template #actions>
      <template v-if="entries && canSelect && canSave && !download">
        <b-button v-if="selectedFiles.length > 0" variant="primary" @click="downloadSelected">
          <b-icon-download class="me-1" />
          {{ downloadSelectedText }}
        </b-button>
        <span v-else class="small text-body-secondary">{{ $t('fileViewer.archive.selectFiles') }}</span>
      </template>
    </template>
  </FileViewerModal>
</template>

<script>
import { markRaw } from 'vue';
import { BProgress } from 'bootstrap-vue-next';
import { ArrayTableProvider } from '../../tables/TableProvider.js';
import { mapState } from 'vuex';
import { formatFileSize, formatMediaType } from '@radiantearth/stac-fields/formatters';
import FileViewerModal from './FileViewerModal.vue';
import ViewerMixin from './ViewerMixin';
import DataTable from './DataTable.vue';
import StacFieldsMixin from '../StacFieldsMixin';
import { isAbortError } from '../../io/source.js';
import { canSaveStreams, saveStream } from '../../io/download.js';

let uid = 0;

function htmlToText(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.textContent;
}

export default {
  name: 'ArchiveViewer',
  components: {
    BProgress,
    DataTable,
    FileViewerModal
  },
  mixins: [
    ViewerMixin,
    StacFieldsMixin({ formatFileSize, formatMediaType })
  ],
  data() {
    return {
      uid: uid++,
      entries: null,
      comment: '',
      truncated: false,
      bytes: null,
      // Readers may leave out extract() or bundle() if their format doesn't support it
      canBundle: false,
      canSelect: false,
      filteredRows: null,
      selected: new Set(),
      download: null,
      downloadError: null,
      canSave: canSaveStreams()
    };
  },
  computed: {
    ...mapState(['uiLanguage']),
    formattedLoaded() {
      return this.formatFileSize(this.download.loaded);
    },
    // Without a total, the bar is full and animated
    progressValue() {
      return this.download.total ? this.download.loaded : 1;
    },
    progressMax() {
      return this.download.total || 1;
    },
    formattedDownloadTotal() {
      return this.formatFileSize(this.download.total);
    },
    files() {
      return this.entries ? this.entries.filter(entry => !entry.isDirectory) : [];
    },
    fileCount() {
      return this.files.length;
    },
    totalSize() {
      return this.files.reduce((sum, entry) => sum + entry.size, 0);
    },
    formattedTotalSize() {
      return this.formatFileSize(this.totalSize);
    },
    directoryFiles() {
      const map = new Map();
      // The directory paths as tree of their parts, so that the work for a file grows only with the length of its name
      const root = { children: new Map(), files: null };
      for (const dir of this.entries || []) {
        if (dir.isDirectory) {
          let node = root;
          for (const part of dir.name.replace(/\/$/, '').split('/')) {
            if (!node.children.has(part)) {
              node.children.set(part, { children: new Map(), files: null });
            }
            node = node.children.get(part);
          }
          node.files = node.files ?? [];
          map.set(dir.index, node.files);
        }
      }
      // A file belongs to the directories of all its parent paths
      for (const file of this.files) {
        if (this.canDownloadEntry(file)) {
          const parts = file.name.split('/');
          let node = root;
          for (let i = 0; node && i < parts.length - 1; i++) {
            node = node.children.get(parts[i]);
            node?.files?.push(file);
          }
        }
      }
      return map;
    },
    filteredEntries() {
      return this.filteredRows ? this.filteredRows.map(row => row.entry) : this.entries || [];
    },
    provider() {
      if (!this.entries) {
        return null;
      }
      const size = { searchable: false, align: 'end', format: value => value === null ? '' : htmlToText(this.formatFileSize(value)) };
      const columns = [
        { id: 'name', name: this.$t('fields.Name'), maxChars: 60 },
        { id: 'size', name: this.$t('fields.Size'), ...size },
        { id: 'compressedSize', name: this.$t('compressed'), ...size },
        { id: 'modified', name: this.$t('fields.Updated'), searchable: false, format: date => this.formatDate(date) }
      ];
      // Formats without compression (e.g. tar) have no compressed size
      const compressed = this.entries.some(entry => typeof entry.compressedSize === 'number');
      const rows = this.entries.map(entry => Object.assign([
        entry.name,
        entry.isDirectory ? null : entry.size,
        entry.isDirectory ? null : entry.compressedSize ?? null,
        entry.modified
      ], { entry }));
      if (!compressed) {
        columns.splice(2, 1);
        rows.forEach(row => row.splice(2, 1));
      }
      return markRaw(new ArrayTableProvider(columns, rows));
    },
    selectableListed() {
      return this.filteredEntries.filter(entry => !entry.isDirectory && this.canDownloadEntry(entry));
    },
    allSelected() {
      return this.selectableListed.length > 0 && this.selectableListed.every(entry => this.selected.has(entry.index));
    },
    someSelected() {
      return !this.allSelected && this.selectableListed.some(entry => this.selected.has(entry.index));
    },
    selectedFiles() {
      return this.files.filter(entry => this.selected.has(entry.index));
    },
    downloadSelectedText() {
      const count = this.selectedFiles.length;
      if (count === 1 && this.canExtractEntry(this.selectedFiles[0])) {
        return this.$t('fileViewer.archive.downloadSelectedFile');
      }
      const format = htmlToText(this.formatMediaType(this.reader.bundleMediaType, null, { shorten: true }));
      return this.$t('fileViewer.archive.downloadSelectedBundle', { count: this.$n(count), format }, count);
    }
  },
  created() {
    this.run(signal => this.load(signal));
  },
  beforeUnmount() {
    this.unmounted = true;
  },
  methods: {
    async load(signal) {
      const reader = await this.createReader();
      this.setListing(reader, await reader.open({ signal }));
    },
    setFiltered(rows) {
      this.filteredRows = rows ? markRaw([...rows]) : null;
    },
    setListing(reader, { entries, comment = '', truncated = false, bytes = null }) {
      this.canBundle = typeof reader.bundle === 'function';
      this.canSelect = this.canBundle || typeof reader.extract === 'function';
      entries.forEach((entry, index) => entry.index = index);
      this.comment = comment;
      this.truncated = truncated;
      this.bytes = bytes;
      this.entries = markRaw(entries);
    },
    // Without bundle(), only one file can be selected, which needs extract()
    canDownloadEntry(entry) {
      const downloadable = this.reader.canDownload ? this.reader.canDownload(entry) : !entry.isDirectory && !entry.encrypted;
      return downloadable && (this.canBundle || this.canExtractEntry(entry));
    },
    canExtractEntry(entry) {
      return typeof this.reader.extract === 'function' && (!this.reader.canExtract || this.reader.canExtract(entry));
    },
    isSelectable(entry) {
      if (entry.isDirectory) {
        return this.canBundle && this.directoryFiles.get(entry.index).length > 0;
      }
      return this.canDownloadEntry(entry);
    },
    isSelected(entry) {
      if (entry.isDirectory) {
        const files = this.directoryFiles.get(entry.index);
        return files.length > 0 && files.every(file => this.selected.has(file.index));
      }
      return this.selected.has(entry.index);
    },
    setSelected(files, select) {
      if (select && !this.canBundle) {
        this.selected.clear();
      }
      for (const file of files) {
        if (select) {
          this.selected.add(file.index);
        }
        else {
          this.selected.delete(file.index);
        }
      }
    },
    toggle(entry) {
      const files = entry.isDirectory ? this.directoryFiles.get(entry.index) : [entry];
      this.setSelected(files, !this.isSelected(entry));
    },
    toggleAll() {
      this.setSelected(this.selectableListed, !this.allSelected);
    },
    formatDate(date) {
      if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        return '';
      }
      return date.toLocaleString(this.uiLanguage || undefined, { dateStyle: 'medium', timeStyle: 'short' });
    },
    downloadSelected() {
      const files = this.selectedFiles;
      if (files.length === 1 && this.canExtractEntry(files[0])) {
        const entry = files[0];
        this.save(entry.name.split('/').pop(), entry.size, signal => this.reader.extract(entry, signal));
        return;
      }
      const extension = this.reader.bundleExtension;
      const suffix = `.${extension}`;
      const base = this.filename.toLowerCase().endsWith(suffix) ? this.filename.slice(0, -suffix.length) : this.filename;
      this.save(`${base}-selection${suffix}`, null, async signal => {
        const bundle = await this.reader.bundle(files, signal);
        if (this.download) {
          this.download.total = bundle.size;
        }
        return bundle;
      });
    },
    async save(filename, size, open) {
      const controller = new AbortController();
      this.downloadError = null;
      this.download = { filename, loaded: 0, total: size, controller: markRaw(controller) };
      try {
        await saveStream(this.$store, {
          filename,
          open: () => open(controller.signal),
          signal: controller.signal,
          onProgress: loaded => {
            if (this.download) {
              this.download.loaded = loaded;
            }
          }
        });
      } catch (error) {
        if (!isAbortError(error) && !controller.signal.aborted) {
          console.error(error);
          const message = await this.getErrorMessage(error);
          if (this.unmounted) {
            this.$store.commit('showGlobalError', { error: new Error(message) });
          }
          else {
            this.downloadError = message;
          }
        }
      } finally {
        this.download = null;
      }
    }
  }
};
</script>

<style lang="scss" scoped>
.entry {
  display: flex;
  align-items: center;

  // Long paths are cut off at the start, so that the file name stays visible
  label {
    cursor: pointer;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
  }
}
</style>
