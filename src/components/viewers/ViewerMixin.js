import { markRaw } from 'vue';
import { isAbortError, toUserError } from '../../viewers/source.js';
import { createReader, getLimits } from '../../viewers/index.js';

export default {
  props: {
    source: {
      type: Object,
      required: true
    },
    plugin: {
      type: Object,
      required: true
    },
    filename: {
      type: String,
      required: true
    },
    // Selector of the element in the footer of the dialog for actions of the viewer
    actionsTarget: {
      type: String,
      default: null
    }
  },
  data() {
    return {
      loading: false,
      error: null,
      abortController: markRaw(new AbortController())
    };
  },
  computed: {
    limits() {
      return getLimits(this.plugin.group);
    }
  },
  beforeUnmount() {
    this.abortController.abort();
    this.reader?.close();
  },
  methods: {
    async createReader() {
      this.reader?.close();
      const reader = markRaw(await createReader(this.plugin, this.source));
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
