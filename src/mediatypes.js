import contentType from 'content-type';

/**
 * Parses a media type with its parameters, e.g. `text/plain; charset=utf-8`.
 * Returns the type and the parameter names in lowercase, or `null` if the media type is invalid.
 */
export function parseMediaType(type) {
  if (typeof type !== 'string') {
    return null;
  }
  try {
    return contentType.parse(type);
  } catch {
    return null;
  }
}

/**
 * Returns the media type in lowercase without parameters, or `null` if it is invalid.
 */
export function getMediaType(type) {
  return parseMediaType(type)?.type ?? null;
}
