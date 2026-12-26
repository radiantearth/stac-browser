<template>
  <div class="virtual-table">
    <div ref="scroller" class="virtual-table-scroller" :style="{ maxHeight: height, scrollPaddingTop: `${headerHeight}px` }">
      <table
        class="table table-sm table-hover mb-0" role="grid" :aria-label="label"
        :aria-rowcount="ariaRowCount" :aria-colcount="columns.length + firstColumn" :style="{ width: tableWidth }"
        @keydown="onKeydown" @focusin="onFocusin" @focusout="onFocusout"
      >
        <colgroup>
          <col :style="{ width: rowNumberWidth }">
          <col v-if="hasPrefix" :style="{ width: prefixWidth }">
          <col v-if="leftSpace > 0" :style="{ width: `${leftSpace}px` }">
          <col v-for="col in visibleColumns" :key="col.index" :style="{ width: col.index < columns.length - 1 ? `${col.size}px` : null }">
          <col v-if="rightSpace > 0" :style="{ width: `${rightSpace}px` }">
        </colgroup>
        <thead ref="thead">
          <tr aria-rowindex="1">
            <th scope="col" aria-colindex="1" :tabindex="tabindex(-1, -1)" data-row="-1" data-col="-1" class="row-number">
              <span class="visually-hidden">{{ $t('table.rowNumber') }}</span>
            </th>
            <th v-if="hasPrefix" scope="col" aria-colindex="2" class="prefix">
              <slot name="prefixHeader" />
            </th>
            <th v-if="leftSpace > 0" aria-hidden="true" class="spacer" />
            <th
              v-for="{ index: c, column } in visibleColumns" :key="c" scope="col" :aria-colindex="c + firstColumn + 1"
              :tabindex="tabindex(-1, c)" :data-row="-1" :data-col="c" :title="columnTitle(column, c)"
              :class="{ 'text-end': column.align === 'end' }"
            >
              {{ columnName(column, c) }}
            </th>
            <th v-if="rightSpace > 0" aria-hidden="true" class="spacer" />
          </tr>
        </thead>
        <tbody @click="onClick">
          <tr v-if="topSpace > 0" aria-hidden="true" class="spacer">
            <td :colspan="renderedColumns" :style="{ height: `${topSpace}px` }" />
          </tr>
          <tr
            v-for="row in visibleRows" :key="row.index" :ref="measureRow" :data-index="row.index"
            :aria-rowindex="row.index + 2" :aria-expanded="String(row.expanded)"
            :class="{ expanded: row.expanded, odd: row.index % 2 === 0 }" :style="{ height: `${ROW_HEIGHT}px` }"
          >
            <th scope="row" aria-colindex="1" :tabindex="tabindex(row.index, -1)" :data-row="row.index" data-col="-1" class="row-number">
              {{ row.index + 1 }}
            </th>
            <template v-if="row.cells">
              <td v-if="hasPrefix" aria-colindex="2" class="prefix">
                <slot name="prefix" :cells="row.cells" :index="row.index" />
              </td>
              <td v-if="leftSpace > 0" aria-hidden="true" class="spacer" />
              <td
                v-for="{ index: c, column } in visibleColumns" :key="c" :aria-colindex="c + firstColumn + 1"
                :tabindex="tabindex(row.index, c)" :data-row="row.index" :data-col="c"
                :title="cellLoaded(row, c) ? cellTitle(row.cells[c], column) : null" :class="{ 'text-end': column.align === 'end' }"
              >
                <div v-if="cellLoaded(row, c)" class="cell-content">
                  <slot name="cell" :value="row.cells[c]" :column="column" :cells="row.cells" :text="formatValue(row.cells[c], column, row.expanded)">
                    {{ formatValue(row.cells[c], column, row.expanded) }}
                  </slot>
                </div>
                <span v-else class="cell-loading">…</span>
              </td>
              <td v-if="rightSpace > 0" aria-hidden="true" class="spacer" />
            </template>
            <td
              v-else :colspan="renderedColumns - 1" class="loading-row" aria-colindex="2"
              :tabindex="row.index === focusRow ? 0 : -1" :data-row="row.index"
            >
              {{ $t('loading') }}
            </td>
          </tr>
          <tr v-if="bottomSpace > 0" aria-hidden="true" class="spacer">
            <td :colspan="renderedColumns" :style="{ height: `${bottomSpace}px` }" />
          </tr>
          <tr v-if="emptyText && complete && shownRowCount === 0" class="empty-row">
            <td :colspan="renderedColumns" class="fst-italic text-body-secondary">{{ emptyText }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="virtual-table-status small text-body-secondary mt-1 mb-0" aria-live="polite">
      <b-spinner v-if="loading" small class="me-1" />
      {{ statusText }}
      <template v-if="!complete && shownRowCount < rowLimit"> &middot; {{ $t('table.scrollToLoadMore') }}</template>
    </p>
  </div>
</template>

<script>
import { computed, markRaw, ref, toRaw } from 'vue';
import { mapState } from 'vuex';
import { observeElementRect, useVirtualizer } from '@tanstack/vue-virtual';
import { cellToText } from '../tables/TableProvider.js';

const ROW_HEIGHT = 31;
// Firefox limits the height of elements to 17,895,698 px (about 577,000 rows), expanded rows are higher
const MAX_ROWS = 500000;
const MAX_CELL_LENGTH = 300;
const MAX_TITLE_LENGTH = 2000;
const MAX_EXPANDED_LENGTH = 100000;
const MAX_CACHED_PAGES = 20;
const STREAM_OVERSCAN = 10;
const STREAM_STEP = 100;

// Without layout (e.g. in tests) the size of the scroll element is 0
const observeRect = (instance, callback) => observeElementRect(instance, rect => callback({
  width: rect.width || 1000,
  height: rect.height || 600
}));

/**
 * Table that renders only the visible rows and columns of a TableProvider (see src/tables/TableProvider.js).
 * Long values are cut off, a click on a row (or Enter) shows its values completely.
 * The slots `prefixHeader` and `prefix` add a column after the row numbers (e.g. for checkboxes),
 * the slot `cell` replaces the content of the cells.
 */
export default {
  name: 'VirtualTable',
  props: {
    provider: {
      type: Object,
      required: true
    },
    label: {
      type: String,
      default: null
    },
    height: {
      type: String,
      default: '60vh'
    },
    pageSize: {
      type: Number,
      default: 1000
    },
    columnBlockSize: {
      type: Number,
      default: 50
    },
    prefixWidth: {
      type: String,
      default: '2.5rem'
    },
    // Shown in the table if it has no rows
    emptyText: {
      type: String,
      default: null
    }
  },
  setup() { // eslint-disable-line vue/component-api-style
    const scroller = ref(null);
    const virtualRowCount = ref(0);
    const headerHeight = ref(ROW_HEIGHT);
    const columnSizes = ref([]);
    const columnOffset = ref(0);
    const rowVirtualizer = useVirtualizer(computed(() => ({
      count: virtualRowCount.value,
      getScrollElement: () => scroller.value,
      estimateSize: () => ROW_HEIGHT,
      overscan: 10,
      scrollMargin: headerHeight.value,
      scrollPaddingStart: headerHeight.value,
      observeElementRect: observeRect
    })));
    const columnVirtualizer = useVirtualizer(computed(() => ({
      horizontal: true,
      count: columnSizes.value.length,
      getScrollElement: () => scroller.value,
      estimateSize: index => columnSizes.value[index],
      overscan: 2,
      scrollMargin: columnOffset.value,
      observeElementRect: observeRect
    })));
    return { scroller, virtualRowCount, headerHeight, columnSizes, columnOffset, rowVirtualizer, columnVirtualizer };
  },
  data() {
    return {
      columns: [],
      rowCount: 0,
      totalRows: null,
      totalRowsEstimated: false,
      complete: false,
      truncated: false,
      providerLoading: false,
      pendingPages: 0,
      version: 0,
      focusRow: -1,
      focusCol: -1,
      hasFocus: false,
      expandedRow: -1,
      columnChars: [],
      charWidth: 8,
      cellPadding: 16,
      ROW_HEIGHT,
      // Not reactive, changes are signalled through `version`
      pages: markRaw(new Map()),
      measuredBlocks: markRaw(new Set()),
      abortController: markRaw(new AbortController())
    };
  },
  computed: {
    ...mapState(['uiLanguage']),
    hasPrefix() {
      return Boolean(this.$slots.prefix);
    },
    firstColumn() {
      return this.hasPrefix ? 2 : 1;
    },
    columnar() {
      return Boolean(this.provider.columnar);
    },
    loading() {
      return this.providerLoading || this.pendingPages > 0;
    },
    rowLimit() {
      return MAX_ROWS;
    },
    shownRowCount() {
      return Math.min(this.rowCount, this.rowLimit);
    },
    limited() {
      return this.truncated || this.rowCount > this.rowLimit || (this.complete && this.totalRows !== null && this.totalRows > this.shownRowCount);
    },
    virtualRows() {
      return this.rowVirtualizer.getVirtualItems();
    },
    visibleRows() {
      this.version;
      return this.virtualRows.map(item => this.getRow(item.index));
    },
    rowWindow() {
      const last = this.virtualRows.at(-1);
      return last ? [this.virtualRows[0].index, last.index + 1] : [0, 0];
    },
    topSpace() {
      return this.virtualRows.length > 0 ? this.virtualRows[0].start - this.headerHeight : 0;
    },
    bottomSpace() {
      const last = this.virtualRows.at(-1);
      return last ? Math.max(0, this.rowVirtualizer.getTotalSize() - (last.end - this.headerHeight)) : 0;
    },
    virtualColumns() {
      return this.columnVirtualizer.getVirtualItems();
    },
    visibleColumns() {
      return this.virtualColumns
        .map(item => ({ index: item.index, size: item.size, column: this.columns[item.index] }))
        .filter(col => col.column);
    },
    focusRendered() {
      if (this.focusRow === -1) {
        return this.focusCol === -1 || this.visibleColumns.some(col => col.index === this.focusCol);
      }
      const row = this.visibleRows.find(item => item.index === this.focusRow);
      if (!row) {
        return false;
      }
      // Rows that are loading have a single cell for all columns
      return !row.cells || this.focusCol === -1 || this.visibleColumns.some(col => col.index === this.focusCol);
    },
    columnWindow() {
      const last = this.virtualColumns.at(-1);
      return last ? [this.virtualColumns[0].index, last.index + 1] : [0, 0];
    },
    blockRange() {
      if (!this.columnar) {
        return [0, 0];
      }
      const [first, last] = this.columnWindow;
      return [Math.floor(first / this.columnBlockSize), Math.floor(Math.max(last - 1, 0) / this.columnBlockSize)];
    },
    leftSpace() {
      return this.virtualColumns.length > 0 ? this.virtualColumns[0].start - this.columnOffset : 0;
    },
    rightSpace() {
      const last = this.virtualColumns.at(-1);
      return last ? Math.max(0, this.columnVirtualizer.getTotalSize() - (last.end - this.columnOffset)) : 0;
    },
    renderedColumns() {
      return 1 + Number(this.hasPrefix) + Number(this.leftSpace > 0) + this.visibleColumns.length + Number(this.rightSpace > 0);
    },
    ariaRowCount() {
      if (this.complete && !this.limited) {
        return this.shownRowCount + 1;
      }
      if (this.totalRows !== null && !this.totalRowsEstimated) {
        return Math.min(this.totalRows, this.rowLimit) + 1;
      }
      return -1;
    },
    rowNumberWidth() {
      return `${String(Math.max(this.shownRowCount, 1)).length + 2}ch`;
    },
    tableWidth() {
      const widths = this.hasPrefix ? [this.rowNumberWidth, this.prefixWidth] : [this.rowNumberWidth];
      return `calc(${widths.join(' + ')} + ${this.columnVirtualizer.getTotalSize()}px)`;
    },
    statusText() {
      const count = this.$n(this.shownRowCount);
      if (!this.complete) {
        if (this.totalRows !== null) {
          const total = this.$n(this.totalRows);
          return this.$t(this.totalRowsEstimated ? 'table.loadedRowsOfEstimate' : 'table.loadedRowsOf', { count, total });
        }
        return this.$t('table.loadedRows', { count }, this.shownRowCount);
      }
      if (this.limited) {
        if (this.totalRows !== null) {
          const total = this.$n(this.totalRows);
          return this.$t(this.totalRowsEstimated ? 'table.limitedRowsOfEstimate' : 'table.limitedRowsOf', { count, total });
        }
        return this.$t('table.limitedRows', { count }, this.shownRowCount);
      }
      return this.$t('table.rows', { count }, this.shownRowCount);
    }
  },
  watch: {
    provider: {
      immediate: true,
      handler(provider, oldProvider) {
        oldProvider?.removeEventListener('change', this.sync);
        this.reset();
        provider.addEventListener('change', this.sync);
        this.sync();
      }
    },
    shownRowCount: {
      immediate: true,
      handler(count) {
        this.virtualRowCount = count;
      }
    },
    rowWindow(range, old) {
      if (range[0] !== old[0] || range[1] !== old[1]) {
        this.loadVisible();
      }
    },
    blockRange(range, old) {
      if (range[0] !== old[0] || range[1] !== old[1]) {
        this.loadVisible();
      }
    },
    rowNumberWidth() {
      this.$nextTick(() => this.measureOffset());
    },
    hasPrefix() {
      this.$nextTick(() => this.measureOffset());
    },
    // Values are formatted when they're shown, e.g. dates in the language of the interface
    uiLanguage() {
      this.columnChars = this.columns.map((column, c) => this.columnName(column, c).length);
      for (const entry of this.pages.values()) {
        if (entry.rows) {
          this.fitColumns(entry.rows, 0, this.columns.length);
        }
      }
      this.updateColumnSizes();
      this.version++;
    }
  },
  mounted() {
    this.measureText();
    this.headerHeight = this.$refs.thead.offsetHeight || ROW_HEIGHT;
    this.measureOffset();
    this.updateColumnSizes();
  },
  updated() {
    this.applyFocus();
  },
  beforeUnmount() {
    this.abortController.abort();
    this.provider.removeEventListener('change', this.sync);
  },
  methods: {
    reset() {
      this.pages.clear();
      this.measuredBlocks.clear();
      this.focusRow = -1;
      this.focusCol = -1;
      this.expandedRow = -1;
      if (this.$refs.scroller) {
        this.$refs.scroller.scrollTop = 0;
        this.$refs.scroller.scrollLeft = 0;
      }
    },
    sync() {
      const p = this.provider;
      const columnsChanged = p.columns !== toRaw(this.columns);
      const shown = Math.min(p.rowCount, this.rowLimit);
      if (columnsChanged || p.rowCount < this.rowCount) {
        // The rows were replaced, e.g. because the header row was switched
        this.pages.clear();
        this.measuredBlocks.clear();
        this.expandedRow = -1;
      }
      else {
        // Pages at the end may have been incomplete
        for (const [page, entry] of this.pages) {
          if (entry.rows && entry.rows.length < Math.min(this.pageSize, shown - page * this.pageSize)) {
            this.pages.delete(page);
          }
        }
      }
      this.columns = p.columns;
      this.rowCount = p.rowCount;
      this.totalRows = p.totalRows;
      this.totalRowsEstimated = p.totalRowsEstimated;
      this.complete = p.complete;
      this.truncated = p.truncated;
      this.providerLoading = Boolean(p.loading);
      if (columnsChanged) {
        this.columnChars = p.columns.map((column, c) => this.columnName(column, c).length);
        this.updateColumnSizes();
      }
      this.version++;
      this.$nextTick(() => this.loadVisible());
    },
    loadVisible() {
      const [first, last] = this.rowWindow;
      if (last > first) {
        const firstPage = Math.floor(first / this.pageSize);
        const lastPage = Math.floor((last - 1) / this.pageSize);
        const [firstBlock, lastBlock] = this.blockRange;
        for (let page = firstPage; page <= lastPage; page++) {
          let entry = this.pages.get(page);
          if (!entry) {
            entry = { rows: null, blocks: new Set(), pending: new Set() };
            this.pages.set(page, entry);
          }
          for (let block = firstBlock; block <= lastBlock; block++) {
            if (!entry.blocks.has(block) && !entry.pending.has(block)) {
              this.loadPage(page, block, entry);
            }
          }
        }
        this.evictPages(firstPage, lastPage);
      }
      if (!this.complete && last >= this.shownRowCount - STREAM_OVERSCAN && this.shownRowCount < this.rowLimit) {
        this.loadMore();
      }
    },
    // Lets streaming providers read more rows, the table is updated through their change event
    async loadMore() {
      if (this.loadingMore) {
        return;
      }
      this.loadingMore = true;
      this.pendingPages++;
      try {
        await this.provider.getRows(this.rowCount, Math.min(this.rowCount + STREAM_STEP, this.rowLimit), this.abortController.signal);
      } catch (error) {
        if (error?.name !== 'AbortError') {
          console.error(error);
        }
      } finally {
        this.loadingMore = false;
        this.pendingPages--;
      }
    },
    async loadPage(page, block, entry) {
      entry.pending.add(block);
      const start = page * this.pageSize;
      // Only rows that are available, so that streaming providers don't make the table wait
      const end = Math.min(start + this.pageSize, this.shownRowCount);
      const rowCount = this.rowCount;
      const columnCount = this.columns.length;
      const options = this.columnar ? { columns: [block * this.columnBlockSize, Math.min((block + 1) * this.columnBlockSize, columnCount)] } : undefined;
      this.pendingPages++;
      try {
        const rows = await this.provider.getRows(start, end, this.abortController.signal, options);
        if (this.pages.get(page) !== entry) {
          return;
        }
        entry.pending.delete(block);
        if (this.rowCount !== rowCount && rows.length < Math.min(start + this.pageSize, this.shownRowCount) - start) {
          // The provider got more rows while the page was requested
          this.pages.delete(page);
          this.$nextTick(() => this.loadVisible());
          return;
        }
        if (options) {
          const offset = options.columns[0];
          entry.rows = entry.rows || [];
          rows.forEach((values, i) => {
            const row = entry.rows[i] || (entry.rows[i] = new Array(columnCount));
            values.forEach((value, j) => row[offset + j] = value);
          });
        }
        else {
          entry.rows = rows;
        }
        entry.blocks.add(block);
        if (!this.measuredBlocks.has(block)) {
          this.measuredBlocks.add(block);
          const [from, to] = options ? options.columns : [0, columnCount];
          this.fitColumns(rows, from, to);
        }
        this.version++;
      } catch (error) {
        entry.pending.delete(block);
        if (error?.name !== 'AbortError') {
          console.error(error);
        }
      } finally {
        this.pendingPages--;
      }
    },
    evictPages(first, last) {
      if (this.pages.size <= MAX_CACHED_PAGES) {
        return;
      }
      const far = [...this.pages.keys()]
        .filter(page => page < first || page > last)
        .sort((a, b) => Math.abs(b - first) - Math.abs(a - first));
      for (const page of far.slice(0, this.pages.size - MAX_CACHED_PAGES)) {
        this.pages.delete(page);
      }
    },
    getRow(index) {
      const entry = this.pages.get(Math.floor(index / this.pageSize));
      const cells = entry?.rows?.[index % this.pageSize] || null;
      return { index, cells, blocks: entry?.blocks, expanded: index === this.expandedRow };
    },
    cellLoaded(row, c) {
      return !this.columnar || row.blocks.has(Math.floor(c / this.columnBlockSize));
    },
    // Widens the columns [from, to) to their values in the rows (`rows` start at `from` for columnar providers)
    fitColumns(rows, from, to) {
      const offset = this.columnar ? from : 0;
      const chars = this.columnChars.slice();
      for (let c = from; c < to; c++) {
        const column = this.columns[c];
        for (const row of rows.slice(0, 50)) {
          chars[c] = Math.max(chars[c], this.formatValue(row[c - offset], column).length);
        }
      }
      this.columnChars = chars;
      this.updateColumnSizes();
    },
    updateColumnSizes() {
      this.columnSizes = this.columnChars.map((chars, c) => {
        const max = this.columns[c]?.maxChars ?? 30;
        return Math.round((Math.min(max, Math.max(4, chars)) + 1) * this.charWidth + this.cellPadding);
      });
      this.columnVirtualizer.measure();
      // Without the column widths, the row numbers can fill the whole table, so they're measured again
      this.$nextTick(() => this.measureOffset());
    },
    measureText() {
      const probe = document.createElement('span');
      probe.style.cssText = 'position: absolute; visibility: hidden; white-space: pre';
      probe.textContent = '0'.repeat(10);
      this.$refs.scroller.appendChild(probe);
      this.charWidth = probe.offsetWidth / 10 || this.charWidth;
      probe.remove();
      this.cellPadding = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || this.cellPadding;
    },
    measureOffset() {
      const cells = this.$refs.thead?.querySelectorAll('th.row-number, th.prefix') || [];
      this.columnOffset = [...cells].reduce((sum, th) => sum + th.offsetWidth, 0);
    },
    columnName(column, index) {
      return column.name || this.$t('table.column', { index: index + 1 });
    },
    columnTitle(column, index) {
      const name = this.columnName(column, index);
      return column.type ? `${name} (${column.type})` : name;
    },
    formatValue(value, column, expanded = false) {
      const text = cellToText(value, column);
      const max = expanded ? MAX_EXPANDED_LENGTH : MAX_CELL_LENGTH;
      return text.length > max ? `${text.slice(0, max)}…` : text;
    },
    cellTitle(value, column) {
      const text = cellToText(value, column);
      if (text.length === 0) {
        return null;
      }
      return text.length > MAX_TITLE_LENGTH ? `${text.slice(0, MAX_TITLE_LENGTH)}…` : text;
    },
    measureRow(el) {
      if (el) {
        this.rowVirtualizer.measureElement(el);
      }
    },
    tabindex(row, col) {
      // The table stays reachable with Tab if the focused cell was scrolled out of the rendered cells
      if (row === -1 && col === -1 && !this.focusRendered) {
        return 0;
      }
      return row === this.focusRow && col === this.focusCol ? 0 : -1;
    },
    onFocusin(event) {
      this.hasFocus = true;
      const cell = event.target.closest('[data-row]');
      if (cell) {
        this.focusRow = Number.parseInt(cell.dataset.row, 10);
        // Rows that are loading have a single cell, the column is kept for when the cells are shown
        if (typeof cell.dataset.col !== 'undefined') {
          this.focusCol = Number.parseInt(cell.dataset.col, 10);
        }
      }
    },
    onFocusout(event) {
      // Cells that are removed from the DOM lose the focus without a related target
      if (event.relatedTarget && !this.$refs.scroller.contains(event.relatedTarget)) {
        this.hasFocus = false;
      }
    },
    applyFocus() {
      const scroller = this.$refs.scroller;
      if (!scroller) {
        return;
      }
      const active = scroller.getRootNode().activeElement || document.activeElement;
      if (this.pendingFocus) {
        // The cell is rendered once the table has scrolled to it
        const cell = this.getCell(this.focusRow, this.focusCol);
        if (cell) {
          this.pendingFocus = false;
          if (cell !== active) {
            cell.focus({ preventScroll: true });
          }
        }
        return;
      }
      // Only if the focus fell back to the page or a container (e.g. a modal), not if the user moved it elsewhere
      const lost = !active || active === document.body || (active !== scroller && active.contains(scroller));
      if (this.hasFocus && lost) {
        this.getCell(this.focusRow, this.focusCol)?.focus({ preventScroll: true });
      }
    },
    getCell(row, col) {
      const scroller = this.$refs.scroller;
      return scroller?.querySelector(`[data-row="${row}"][data-col="${col}"]`)
        || scroller?.querySelector(`[data-row="${row}"].loading-row`);
    },
    isInteractive(target) {
      return Boolean(target.closest('input, label, a, button, select, textarea'));
    },
    onClick(event) {
      if (this.isInteractive(event.target)) {
        return;
      }
      const cell = event.target.closest('[data-row]');
      const row = cell ? Number.parseInt(cell.dataset.row, 10) : -1;
      if (row >= 0) {
        this.toggleExpanded(row);
      }
    },
    toggleExpanded(row) {
      this.expandedRow = this.expandedRow === row ? -1 : row;
    },
    onKeydown(event) {
      if (this.isInteractive(event.target)) {
        return;
      }
      let row = this.focusRow;
      let col = this.focusCol;
      switch (event.key) {
        case 'Enter':
          if (row >= 0) {
            event.preventDefault();
            this.toggleExpanded(row);
          }
          return;
        case 'ArrowDown':
          row++;
          break;
        case 'ArrowUp':
          row--;
          break;
        case 'ArrowRight':
          col++;
          break;
        case 'ArrowLeft':
          col--;
          break;
        case 'PageDown':
          row += this.pageRows();
          break;
        case 'PageUp':
          row -= this.pageRows();
          break;
        case 'Home':
          col = -1;
          if (event.ctrlKey) {
            row = -1;
          }
          break;
        case 'End':
          col = this.columns.length - 1;
          if (event.ctrlKey) {
            row = this.shownRowCount - 1;
          }
          break;
        default:
          return;
      }
      event.preventDefault();
      this.focusCell(row, col);
    },
    pageRows() {
      return Math.max(1, Math.floor((this.$refs.scroller.clientHeight - this.headerHeight) / ROW_HEIGHT) - 1);
    },
    focusCell(row, col) {
      row = Math.max(-1, Math.min(row, this.shownRowCount - 1));
      col = Math.max(-1, Math.min(col, this.columns.length - 1));
      this.focusRow = row;
      this.focusCol = col;
      this.pendingFocus = true;
      const scroller = this.$refs.scroller;
      if (row < 0) {
        scroller.scrollTop = 0;
      }
      else {
        this.rowVirtualizer.scrollToIndex(row, { align: 'auto' });
      }
      if (col < 0) {
        scroller.scrollLeft = 0;
      }
      else {
        this.columnVirtualizer.scrollToIndex(col, { align: 'auto' });
      }
      this.$nextTick(() => this.applyFocus());
    }
  }
};
</script>

<style lang="scss" scoped>
.virtual-table-scroller {
  overflow: auto;
  border: var(--bs-border-width) var(--bs-border-style) var(--bs-border-color);
  border-radius: var(--bs-border-radius);
}

table {
  table-layout: fixed;
  min-width: 100%;

  th, td {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--bs-body-bg);
    box-shadow: inset 0 -1px 0 var(--bs-border-color);
  }

  // Striped by row number, as the rows before the first rendered row are a single spacer row
  tbody tr.odd > * {
    --bs-table-color-type: var(--bs-table-striped-color);
    --bs-table-bg-type: var(--bs-table-striped-bg);
  }

  .row-number {
    text-align: right;
    color: var(--bs-secondary-color);
    font-weight: normal;
  }

  .spacer, .spacer td {
    padding: 0;
    border: 0;
  }

  .loading-row, .cell-loading {
    color: var(--bs-secondary-color);
  }

  tbody tr[aria-rowindex] {
    cursor: pointer;
  }

  .cell-content {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  tr.expanded {
    th, td {
      vertical-align: top;
      white-space: normal;
    }

    .cell-content {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      max-height: 25vh;
      overflow: auto;
    }
  }

  [tabindex="0"]:focus {
    outline: 2px solid var(--bs-primary);
    outline-offset: -2px;
  }
}
</style>
