import Markdown from './src/viewers/Markdown.js';
import Text from './src/viewers/Text.js';

/**
 * Format plugins for the file viewers, which show the content of assets and links, see docs/file-viewers.md.
 * The first plugin that supports the media type of a file is used.
 */
export default {
  Markdown,
  Text
};
