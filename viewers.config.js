import CSV from './src/viewers/CSV.js';
import Image from './src/viewers/Image.js';
import JSON from './src/viewers/JSON.js';
import Markdown from './src/viewers/Markdown.js';
import Text from './src/viewers/Text.js';
import XLSX from './src/viewers/XLSX.js';
import XML from './src/viewers/XML.js';
import ZIP from './src/viewers/ZIP.js';

/**
 * Format plugins for the file viewers, which show the content of assets and links, see docs/file-viewers.md.
 * The first plugin that supports the media type of a file is used.
 */
export default {
  CSV,
  Image,
  JSON,
  Markdown,
  Text,
  XLSX,
  XML,
  ZIP
};
