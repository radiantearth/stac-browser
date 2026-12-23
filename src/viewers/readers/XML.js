import { TextFileReader } from '../../io/source.js';
import { peekStream } from '../../io/stream.js';
import { prettyPrintXml } from '../../formats/xml.js';

// The encoding in the XML declaration, optionally after a UTF-8 BOM (decoded as Latin-1)
const DECLARATION = /^(?:ï»¿)?<\?xml\s[^>]*?\bencoding\s*=\s*["']([\w.:-]+)["']/;

// XML files in UTF-16 start with a byte order mark
function getUtf16Charset(head) {
  if (head[0] === 0xFF && head[1] === 0xFE) {
    return 'utf-16le';
  }
  if (head[0] === 0xFE && head[1] === 0xFF) {
    return 'utf-16be';
  }
  return null;
}

class XmlReader extends TextFileReader {

  constructor(source, { limits }) {
    super(source, { maxBytes: limits.maxWholeFileBytes });
    this.maxFormattedLength = limits.maxFormattedLength;
    this.language = () => import('@shikijs/langs/xml');
  }

  // Without a charset in the response or the media type, the byte order mark or the XML declaration names it
  async openStream(signal) {
    const result = await super.openStream(signal);
    if (result.charset) {
      return result;
    }
    const { head, stream } = await peekStream(result.stream, 256);
    const match = new TextDecoder('latin1').decode(head.subarray(0, 256)).match(DECLARATION);
    return { stream, charset: getUtf16Charset(head) ?? (match ? match[1] : null) };
  }

  transform(content) {
    return { ...content, text: prettyPrintXml(content.text, this.maxFormattedLength), invalid: false };
  }

}

export default (source, options) => new XmlReader(source, options);
