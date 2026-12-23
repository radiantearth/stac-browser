import { TextFileReader } from '../../io/source.js';
import { peekStream } from '../../io/stream.js';
import { prettyPrintXml } from '../../formats/xml.js';

// The encoding in the XML declaration, optionally after a UTF-8 BOM (decoded as Latin-1)
const DECLARATION = /^(?:ï»¿)?<\?xml\s[^>]*?\bencoding\s*=\s*["']([\w.:-]+)["']/;

// UTF-16 without byte order mark, recognized by the start of the XML declaration
function getUtf16Charset(head) {
  if (head[0] === 0x3C && head[1] === 0x00 && head[2] === 0x3F && head[3] === 0x00) {
    return 'utf-16le';
  }
  if (head[0] === 0x00 && head[1] === 0x3C && head[2] === 0x00 && head[3] === 0x3F) {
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

  // Without a charset in the response or the media type, the XML declaration names it (a byte order mark overrides it)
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
