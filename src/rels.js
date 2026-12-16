import { hierarchical, pagination, queryables, sortables } from "stac-js/src/relationtypes.js";
import { stacNavigation, hidden } from "../relationTypes.config.js";

// STAC relation types

// Rels that STAC Browser can navigate to and display natively (i.e. Collections, Catalogs and Items)
export const stacBrowserNavigatesTo = [
  'canonical', // Links to other catalogs or items v
  'related',
  'derived_from', // processing extension v
  'source_for',
  'latest-version', // version extension v
  'predecessor-version',
  'successor-version',
  'source', // label extension,
  'alternate' // language extension
].concat(hierarchical).concat(pagination).concat(stacNavigation);

// Rels that are handled in a special way and should not be shown in the link list
export const stacBrowserSpecialHandling = [
  'conformance', // API related v
  'data',
  'items',
  'search',
  'aggregate', // (Irrelevant) Extensions v
  'aggregations',
  'collections-search',
  'create-form', // Transactions (RFC 6861), shown in the Manage menu v
  'edit-form',
  'icon', // Other v
  'license',
].concat(hierarchical).concat(pagination).concat(queryables).concat(sortables).concat(hidden);

// OGC APIs
export const ogcRelPrefix = 'http://www.opengis.net/def/rel/ogc/1.0/';
