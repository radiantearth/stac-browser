import { markRaw } from 'vue';
import Utils from '../../utils';
import { FileSource, isAbortError, toUserError } from '../../viewers/source.js';
import { createReader } from '../../viewers/index.js';

// Logic of all viewers, see docs/file-viewers.md
export default {
  props: {
    // The asset or link
    data: {
      type: Object,
      required: true
    },
    plugin: {
      type: Object,
      required: true
    }
  },
  data() {
    return {
      // A new source for each opening, as it caches the size
      source: markRaw(new FileSource(this.$store, this.data)),
      loading: false,
      error: null,
      abortController: markRaw(new AbortController())
    };
  },
  computed: {
    // Viewers return their limits, which the readers receive
    limits() {
      return {};
    },
    filename() {
      return Utils.assetFilename(this.data);
    },
    title() {
      return this.data.title || this.filename;
    }
  },
  beforeUnmount() {
    this.abortController.abort();
    this.reader?.close();
  },
  methods: {
    async createReader() {
      this.reader?.close();
      const reader = markRaw(await createReader(this.plugin, this.source, this.limits));
      if (this.abortController.signal.aborted) {
        reader.close();
      }
      this.reader = reader;
      return reader;
    },
    async run(fn) {
      this.loading = true;
      this.error = null;
      try {
        await fn(this.abortController.signal);
      } catch (error) {
        if (!isAbortError(error) && !this.abortController.signal.aborted) {
          console.error(error);
          this.error = await this.getErrorMessage(error, true);
        }
      } finally {
        this.loading = false;
      }
    },
    // The file errors (e.g. `tooLarge`) are clear on their own, other errors get the context with `inViewer`
    async getErrorMessage(error, inViewer = false) {
      const key = `errors.file.${error?.code}`;
      if (typeof error?.code === 'string' && this.$te(key)) {
        return this.$t(key);
      }
      const { message } = await toUserError(error);
      return inViewer ? this.$t('fileViewer.error', { message }) : message;
    }
  }
};
