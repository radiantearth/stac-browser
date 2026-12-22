import plugins from '../../viewers.config.js';
import { isStacMediaType } from 'stac-js/src/mediatypes.js';
import { stacBrowserNavigatesTo } from '../rels.js';
import { getMediaType } from '../mediatypes.js';

/**
 * Returns the first plugin that shows the given asset or link, or `null` if no plugin shows it.
 * Links that STAC Browser opens itself (e.g. to Items) are not shown in a viewer.
 */
export function getViewer(data, component, { asset = true } = {}) {
  if (typeof data?.href !== 'string') {
    return null;
  }
  if (!asset && isStacMediaType(getMediaType(data.type)) && stacBrowserNavigatesTo.includes(data.rel)) {
    return null;
  }
  for (const [id, Plugin] of Object.entries(plugins)) {
    const plugin = new Plugin(data, component, id);
    if (plugin.viewer && plugin.show) {
      return plugin;
    }
  }
  return null;
}
