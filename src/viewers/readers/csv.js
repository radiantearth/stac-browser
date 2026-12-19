import { DelimitedTextProvider } from '../../formats/csv.js';

const DELIMITERS = [
  { value: ',', label: 'comma' },
  { value: ';', label: 'semicolon' },
  { value: '\t', label: 'tab' },
  { value: '|', label: 'pipe' }
];

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

class DelimitedTextReader {

  constructor(source, { limits }) {
    this.source = source;
    this.limits = limits;
    this.wholeFile = false;
    this.provider = null;
  }

  get options() {
    return [{ id: 'delimiter', value: this.provider?.delimiter ?? null, values: DELIMITERS }];
  }

  async open() {
    const tsv = /tab-separated-values/i.test(this.source.data.type || '');
    await this.openProvider(tsv ? '\t' : null, null);
    return [{ name: null }];
  }

  async setOption(id, value) {
    if (id === 'delimiter' && value !== this.provider?.delimiter) {
      await this.openProvider(value, this.provider?.hasHeader ?? null);
    }
  }

  async openProvider(delimiter, hasHeader) {
    this.close();
    const { limits, source } = this;
    const provider = new DelimitedTextProvider({
      openStream: async signal => {
        const result = await source.streamInParts(limits.partSize, signal, { gunzip: true });
        provider.size = source.size;
        // The whole file is sent at once, so it's read up to the limits right away and the request is stopped
        provider.eager = !result.partial;
        return { ...result, charset: source.getCharset() };
      },
      delimiter,
      delimiters: DELIMITERS.map(item => item.value),
      hasHeader,
      charset: source.getCharset(),
      maxCells: limits.maxCells,
      maxBytes: limits.maxStreamedBytes,
      maxColumns: limits.maxColumns,
      maxFieldLength: limits.maxFieldLength
    });
    this.provider = provider;
    await provider.open();
    if (this.provider !== provider) {
      throw abortError();
    }
  }

  getSheet() {
    return this.provider;
  }

  close() {
    this.provider?.close();
  }

}

export default (source, options) => new DelimitedTextReader(source, options);
