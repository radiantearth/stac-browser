// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import process from 'node:process';
import { formatTemporalExtent, formatTemporalExtents } from '@radiantearth/stac-fields/formatters';
import StaticCatalog from '../fixtures/instances/static.js';
import API from '../fixtures/instances/api.js';
import i18n, { loadDefaultMessages, loadMessages, updateExternals } from '../../src/i18n.js';
import { createSTAC } from '../../src/models/stac.js';
import CatalogView from '../../src/views/Catalog.vue';
import CatalogCard from '../../src/components/Catalog.vue';
import ShowAssetLinkMixin from '../../src/components/ShowAssetLinkMixin.js';

// Midnight in UTC must be detected independently of the time zone of the browser
const timezone = process.env.TZ;
beforeAll(async () => {
  process.env.TZ = 'America/New_York';
  await loadDefaultMessages();
  // stac-fields formats in the locale of the system otherwise
  await updateExternals('en', 'en');
});
afterAll(() => {
  process.env.TZ = timezone;
});

const text = html => {
  const element = document.createElement('div');
  element.innerHTML = html;
  return element;
};

function createCollection(interval = null) {
  const catalog = new StaticCatalog({ url: 'https://stac.example/catalog.json' });
  const collection = catalog.addCollection({ url: 'https://stac.example/collection.json' });
  if (interval) {
    collection.setMetadata({ extent: { spatial: collection.getMetadata().extent.spatial, temporal: { interval } } });
  }
  return createSTAC(collection.build(), collection.getAbsoluteUrl());
}

// The temporal extent in the metadata of the collection page
const page = (data, omitTimeForMidnight = false) => text(CatalogView.computed.temporalExtents.call({ isCollection: true, data, omitTimeForMidnight, formatTemporalExtents }));
// The temporal extent on the card of the collection
const card = (data, omitTimeForMidnight = false) => text(CatalogCard.computed.temporalExtent.call({ data, omitTimeForMidnight, formatTemporalExtent }));

describe.each([
  ['Catalog', page],
  ['Catalog card', card]
])('%s - temporal extents', (name, render) => {
  test('optionally omits midnight', () => {
    expect(render(createCollection(), true).textContent).toBe('2020-01-01 until present');
  });

  test('keeps midnight time by default', () => {
    expect(render(createCollection()).textContent).toBe('2020-01-01 0:00:00 UTC until present');
  });

  test('keeps meaningful times when midnight omission is enabled', () => {
    expect(render(createCollection([['2020-01-01T12:34:56Z', null]]), true).textContent).toBe('2020-01-01 12:34:56 UTC until present');
  });

  test('keeps both midnight dates in a closed interval', () => {
    expect(render(createCollection([['2020-01-01T00:00:00Z', '2020-12-31T00:00:00Z']]), true).textContent).toBe('2020-01-01–12-31');
  });
});

test('Catalog - keeps times when a later interval is not midnight', () => {
  const data = createCollection([
    ['2020-01-01T00:00:00Z', null],
    ['2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'],
    ['2020-06-01T12:34:56Z', null]
  ]);
  const items = [...page(data, true).querySelectorAll('li')].map(li => li.textContent);
  expect(items).toEqual([
    '2020-01-01 00:00:00 UTC–2020-01-02 00:00:00 UTC',
    '2020-06-01 12:34:56 UTC until present'
  ]);
});

test('Catalog card - keeps times when a later interval is not midnight', () => {
  const data = createCollection([
    ['2020-01-01T00:00:00Z', null],
    ['2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'],
    ['2020-06-01T12:34:56Z', null]
  ]);
  expect(card(data, true).textContent).toBe('2020-01-01 0:00:00 UTC until present');
});

// https://github.com/radiantearth/stac-browser/issues/954
test('an open-ended temporal extent keeps its start date in non-English languages', async () => {
  await loadMessages('de');
  await updateExternals('de', 'en');
  i18n.global.locale = 'de';
  try {
    const value = page(createCollection()).textContent;
    expect(value).toContain('2020');
    expect(value).toContain('bis jetzt');
  } finally {
    i18n.global.locale = 'en';
    await updateExternals('en', 'en');
  }
});

test('sortables and queryables links are not listed as additional resources', () => {
  const api = API.minimalApi();
  const collection = api.addCollection('collection');
  collection.addLink({ rel: 'http://www.opengis.net/def/rel/ogc/1.0/sortables', href: `${collection.getAbsoluteUrl()}/sortables`, type: 'application/schema+json' });
  collection.addLink({ rel: 'http://www.opengis.net/def/rel/ogc/1.0/queryables', href: `${collection.getAbsoluteUrl()}/queryables`, type: 'application/schema+json' });
  collection.addLink({ rel: 'describedby', href: 'https://stac.example/docs.html', type: 'text/html', title: 'Documentation' });
  const data = createSTAC(collection.build(), collection.getAbsoluteUrl());
  const rels = ShowAssetLinkMixin.computed.additionalLinks.call({ data }).map(link => link.rel);
  expect(rels).toContain('describedby');
  expect(rels.filter(rel => rel.includes('sortables') || rel.includes('queryables'))).toEqual([]);
});
