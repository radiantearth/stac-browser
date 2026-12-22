// For readers that read the text at once, see TextFileReader
export default {
  data() {
    return {
      content: null,
      truncated: false,
      bytes: 0
    };
  },
  created() {
    this.run(async signal => {
      const reader = await this.createReader();
      const result = await reader.open({ signal });
      const text = result.truncated ? this.markTruncated(result.text) : result.text;
      this.content = { ...result, text, format: reader.format ?? null, language: reader.language ?? null };
      this.truncated = result.truncated;
      this.bytes = result.bytes;
    });
  },
  methods: {
    // Viewers can override it, e.g. to show the note differently
    markTruncated(text) {
      return `${text}… ${this.$t('fileViewer.truncatedEnd')}`;
    }
  }
};
