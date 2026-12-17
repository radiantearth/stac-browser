import { describe, expect, test } from 'vitest';
import Utils from '../../src/utils.js';

describe('URL helpers', () => {
  test('removeTrailingSlash removes all trailing slashes', () => {
    expect(Utils.removeTrailingSlash('https://stac.example/catalog/')).toBe('https://stac.example/catalog');
    expect(Utils.removeTrailingSlash('/path//')).toBe('/path');
    expect(Utils.removeTrailingSlash('/path')).toBe('/path');
  });

  test('equalUrl ignores a trailing slash in the path', () => {
    expect(Utils.equalUrl('https://stac.example/catalog/', 'https://stac.example/catalog')).toBe(true);
    expect(Utils.equalUrl('https://stac.example/catalog?a=1', 'https://stac.example/catalog/?a=1')).toBe(true);
    expect(Utils.equalUrl('https://stac.example/catalog?a=1', 'https://stac.example/catalog?a=2')).toBe(false);
    expect(Utils.equalUrl('https://stac.example/a', 'https://stac.example/b')).toBe(false);
  });

  test('samePath compares scheme, authority and path, but not query and fragment', () => {
    expect(Utils.samePath('https://STAC.example/catalog/?a=1', 'https://stac.example/catalog#x')).toBe(true);
    expect(Utils.samePath('http://stac.example/catalog', 'https://stac.example/catalog')).toBe(false);
    expect(Utils.samePath('https://stac.example/catalog', 'https://stac.example/catalog/sub')).toBe(false);
    expect(Utils.samePath('', 'https://stac.example/catalog')).toBe(false);
  });

  test('setTrailingSlash adds or removes the trailing slash and keeps the query', () => {
    expect(Utils.setTrailingSlash('https://stac.example/catalog?a=1', true)).toBe('https://stac.example/catalog/?a=1');
    expect(Utils.setTrailingSlash('https://stac.example/catalog/?a=1', false)).toBe('https://stac.example/catalog?a=1');
  });

  test('restoreUrlTemplateParams restores only the placeholders of the original URL', () => {
    const original = 'https://tiles.example/{z}/{x}/{y}.png';
    expect(Utils.restoreUrlTemplateParams('https://tiles.example/%7Bz%7D/%7Bx%7D/%7By%7D.png', original)).toBe(original);
    expect(Utils.restoreUrlTemplateParams('https://tiles.example/%7Bq%7D.png', original)).toBe('https://tiles.example/%7Bq%7D.png');
  });
});
