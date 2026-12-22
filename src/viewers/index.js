import plugins from '../../viewers.config.js';
import { isStacMediaType } from 'stac-js/src/mediatypes.js';
import { stacBrowserNavigatesTo } from '../rels.js';
import { getMediaType } from '../mediatypes.js';

function supports(plugin, mediaType) {
  return Boolean(plugin?.component) && Array.isArray(plugin.mediaTypes)
    && plugin.mediaTypes.some(type => type instanceof RegExp ? type.test(mediaType) : type === mediaType);
}

/**
 * Returns the plugin for the media type of the given asset or link, or `null` if no plugin supports it.
 * Links that STAC Browser opens itself (e.g. to Items) are not shown in a viewer.
 */
export function getViewer(data, { asset = true } = {}) {
  const mediaType = getMediaType(data?.type);
  if (typeof data?.href !== 'string' || !mediaType) {
    return null;
  }
  if (!asset && isStacMediaType(mediaType) && stacBrowserNavigatesTo.includes(data.rel)) {
    return null;
  }
  return Object.values(plugins).find(plugin => supports(plugin, mediaType)) || null;
}

export async function createReader(plugin, source, limits) {
  const loaded = await plugin.reader();
  const factory = typeof loaded === 'function' ? loaded : loaded.default;
  return factory(source, { limits });
}
