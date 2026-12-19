import { TextFileReader } from '../../io/source.js';
import { prettyPrintXml } from '../../formats/xml.js';

class XmlReader extends TextFileReader {

  constructor(source, { limits }) {
    super(source, { maxBytes: limits.maxWholeFileBytes });
    this.language = () => import('@shikijs/langs/xml');
  }

  transform(content) {
    return { ...content, text: prettyPrintXml(content.text), invalid: false };
  }

}

export default (source, options) => new XmlReader(source, options);
