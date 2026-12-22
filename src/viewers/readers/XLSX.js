import { SheetProvider, XlsxClient } from '../../formats/xlsxClient.js';

class XlsxReader {

  constructor(source, { limits }) {
    this.limits = limits;
    this.wholeFile = true;
    this.options = [];
    this.client = null;
    this.sheets = [];
    this.providers = [];
  }

  async open({ blob }) {
    this.close();
    const { maxStreamedBytes, maxCells, maxColumns, maxFieldLength } = this.limits;
    this.client = new XlsxClient();
    this.sheets = await this.client.open(blob, { maxBytes: maxStreamedBytes, maxCells, maxColumns, maxFieldLength });
    this.providers = [];
    return this.sheets.map(sheet => ({ name: sheet.name }));
  }

  getSheet(index) {
    if (!this.providers[index]) {
      this.providers[index] = new SheetProvider(this.client, index, this.sheets[index]);
    }
    return this.providers[index];
  }

  close() {
    if (this.client) {
      this.client.terminate();
      this.client = null;
    }
  }

}

export default (source, options) => new XlsxReader(source, options);
