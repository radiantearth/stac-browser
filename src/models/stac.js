import { Catalog, Collection, Item, ItemCollection, CollectionCollection, STAC, STACReference } from 'stac-js';
import Migrate from '@radiantearth/stac-migrate';
import Utils from '../utils';
import { hasText, isObject } from 'stac-js/src/utils.js';
import { toAbsolute } from 'stac-js/src/http.js';
import { markRaw } from 'vue';

function setInternal(stac, key, value) {
  const internalKey = '_' + key;
  stac[internalKey] = value;
  stac._privateKeys.push(internalKey);
}

export function processSTAC(stac, store) {
  if (typeof store.state.preprocessSTAC === 'function') {
    stac = store.state.preprocessSTAC(stac, store.state, store.getters);
  }
  return markRaw(stac);
}

// Some catalogs use invalid media types (e.g. 'image/jpg' instead of 'image/jpeg'),
// which prevents stac-js from detecting displayable images such as thumbnails.
const MEDIA_TYPE_FIXES = {
  'image/jpg': 'image/jpeg'
};

function fixMediaType(ref) {
  if (isObject(ref) && typeof ref.type === 'string') {
    const fixed = MEDIA_TYPE_FIXES[ref.type.toLowerCase()];
    if (fixed) {
      ref.type = fixed;
    }
  }
}

function fixMediaTypes(data) {
  if (!isObject(data)) {
    return;
  }
  for (const key of ['assets', 'item_assets']) {
    if (isObject(data[key])) {
      Object.values(data[key]).forEach(fixMediaType);
    }
  }
  if (Array.isArray(data.links)) {
    data.links.forEach(fixMediaType);
  }
  for (const key of ['features', 'collections']) {
    if (Array.isArray(data[key])) {
      data[key].forEach(fixMediaTypes);
    }
  }
}

// STAC Catalogs don't support assets, so stac-js ignores them.
// Some catalogs still provide thumbnails as assets, so expose them as preview links.
function catalogAssetsToPreviewLinks(data) {
  if (!isObject(data) || data.type !== 'Catalog' || !isObject(data.assets)) {
    return;
  }
  if (!Array.isArray(data.links)) {
    data.links = [];
  }
  for (const [key, asset] of Object.entries(data.assets)) {
    if (!isObject(asset) || !hasText(asset.href)) {
      continue;
    }
    const roles = Array.isArray(asset.roles) ? asset.roles : [];
    const isPreview = key === 'thumbnail' || roles.includes('thumbnail') || roles.includes('overview');
    const exists = data.links.some(link => link.rel === 'preview' && link.href === asset.href);
    if (isPreview && !exists) {
      data.links.push({
        rel: 'preview',
        href: asset.href,
        type: asset.type,
        title: asset.title || data.title || data.id
      });
    }
  }
}

export function createSTAC(data, url = null, store = null, incomplete = false) {
  // Migrate STAC to latest version
  let original = data._original ?? structuredClone(data);
  data = Migrate.stac(data, false);
  fixMediaTypes(data);
  catalogAssetsToPreviewLinks(data);

  // Create stac-js object based on STAC type
  let obj;
  if (data.type === 'Feature') {
    obj = new Item(data, url);
  }
  else if (data.type === 'FeatureCollection') {
    obj = new ItemCollection(data, url);
  }
  else if (data.type === 'Collection' || (!data.type && typeof data.extent !== 'undefined' && typeof data.license !== 'undefined')) {
    obj = new Collection(data, url);
  }
  else if (!data.type && Array.isArray(data.collections)) {
    obj = new CollectionCollection(data, url);
  }
  else {
    obj = new Catalog(data, url);
  }

  // Set stac-browser internal properties
  if (obj.isApiCollection) {
    const originals = obj.isCollectionCollection ? original.collections : original.features;
    obj.getAll().forEach((child, i) => {
      setInternal(child, 'incomplete', true);
      setInternal(child, 'original', originals[i]);
    });
  }
  setInternal(obj, 'original', original);
  if (incomplete) {
    setInternal(obj, 'incomplete', true);
  }

  // Preprocess STAC objects
  if (store && obj.isItemCollection) {
    obj.features = obj.features.map(item => processSTAC(item, store));
  }
  else if (store && obj.isCollectionCollection) {
    obj.collections = obj.collections.map(collection => processSTAC(collection, store));
  }
  else if (store) {
    obj = processSTAC(obj, store);
  }

  return obj;
}

export function addMissingChildren(catalogs, stac) {
  const catalogUrls = new Set(catalogs.map(collection => collection.getAbsoluteUrl()));
  let links = stac.getStacLinksWithRel('child').filter(link => {
    // Don't add links that are already in collections: https://github.com/radiantearth/stac-browser/issues/103
    const absoluteUrl = toAbsolute(link.href, stac.getAbsoluteUrl());
    return !catalogUrls.has(absoluteUrl);
  });
  // place the children first to avoid conflicts with the paginated collections
  // where the children are always at the end and can never be reached due to infinite scrolling
  return links.concat(catalogs);
}

export function getDisplayTitle(entities, fallbackTitle = "") {
  if (!Array.isArray(entities)) {
    entities = [entities];
  }
  const stac = entities.find(o => o instanceof STAC);
  const ref = entities.find(o => o instanceof STACReference);
  const entity = stac || ref;
  if (!entity) {
    return fallbackTitle;
  }
  const title = entity.getMetadata("title");
  if (hasText(title)) {
    return title;
  }
  const id = entity.getMetadata("id");
  if (hasText(id)) {
    return id;
  }
  if (hasText(fallbackTitle)) {
    return fallbackTitle;
  }
  // Use file or directory name from STAC entity as title
  return Utils.titleForHref(entity.getAbsoluteUrl(), true);
}

export function sortStac(entities, sort, uiLanguage) {
  const collator = new Intl.Collator(uiLanguage);
  const field = typeof sort.field === 'string' && sort.field.length > 0 ? sort.field.split(".") : null;
  const getFieldValue = (entity) => {
    if (!field) {
      return getDisplayTitle(entity);
    }
    let value = entity;
    for (let part of field) {
      if (!isObject(value)) {
        return null;
      }
      value = value[part];
      if (typeof value === 'undefined') {
        return null;
      }
    }
    return value;
  };

  const sorted = entities.slice(0).sort((a, b) => {
    const aValue = getFieldValue(a);
    const bValue = getFieldValue(b);
    if (aValue === null && bValue === null) {
      return 0;
    }
    if (aValue === null) {
      return 1;
    }
    if (bValue === null) {
      return -1;
    }
    if (typeof aValue === 'number' && typeof bValue === 'number') {
      return aValue - bValue;
    }
    return collator.compare(String(aValue), String(bValue));
  });
  if (sort.direction === -1) {
    return sorted.reverse();
  }
  return sorted;
}
