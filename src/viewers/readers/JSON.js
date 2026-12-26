import { TextFileReader } from '../../io/source.js';
import { prettyPrintJson } from '../../formats/json.js';

class JsonReader extends TextFileReader {

  constructor(source, { limits }) {
    super(source, { maxBytes: limits.maxWholeFileBytes });
    this.maxFormattedLength = limits.maxFormattedLength;
    this.language = () => import('@shikijs/langs/json');
  }

  transform(content) {
    if (!content.truncated) {
      try {
        JSON.parse(content.text);
      } catch {
        return { ...content, invalid: true };
      }
    }
    return { ...content, text: prettyPrintJson(content.text, this.maxFormattedLength), invalid: false };
  }

}

export default (source, options) => new JsonReader(source, options);
