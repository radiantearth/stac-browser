import { TextFileReader } from '../../io/source.js';

class TextReader extends TextFileReader {

  constructor(source, { limits }, format) {
    super(source, { maxBytes: limits.maxWholeFileBytes });
    this.format = format;
  }

}

export default (source, options) => new TextReader(source, options, 'plain');

export const markdown = (source, options) => new TextReader(source, options, 'markdown');
