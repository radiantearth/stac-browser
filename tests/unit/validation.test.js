// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { http, HttpResponse } from 'msw';
import { createTestStore, mountWithStore, useMockServer } from './app.js';
import StaticCatalog from '../fixtures/instances/static.js';
import { createSTAC } from '../../src/models/stac.js';
import Validation from '../../src/components/Validation.vue';

// The validation result in the source panel, validated against mocked schemas

const ROOT_URL = 'https://stac.example/catalog.json';

const server = useMockServer();

// The schemas of STAC 1.0.0 require a property that the catalogs don't have
function serveSchemas() {
  server.use(
    http.get('https://schemas.stacspec.org/*', ({ request }) => HttpResponse.json(
      request.url.includes('/v1.0.0/') ? { type: 'object', required: ['missing'] } : { type: 'object' }
    )),
    http.get('https://stac-extensions.github.io/*', () => HttpResponse.json({ type: 'object' }))
  );
}

function mountValidation(stacVersion) {
  serveSchemas();
  const catalog = new StaticCatalog({ url: ROOT_URL });
  catalog.root.setMetadata({ stac_version: stacVersion });
  const { store } = createTestStore({ catalogUrl: ROOT_URL });
  const data = createSTAC(catalog.root.build(), ROOT_URL);
  return mountWithStore(Validation, { store, props: { data }, stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } });
}

test('a valid catalog shows the passed validation with a link to the report', async () => {
  const wrapper = await mountValidation('1.1.0');
  await expect.poll(() => wrapper.find('.btn-success').exists()).toBe(true);
  expect(wrapper.find('.btn-success').text()).toBe('yes');
  expect(wrapper.find('.btn-success').attributes('href')).toBe('/validation/');
});

test('an invalid catalog shows the failed validation', async () => {
  const wrapper = await mountValidation('1.0.0');
  await expect.poll(() => wrapper.find('.btn-danger').exists()).toBe(true);
  expect(wrapper.find('.btn-danger').text()).toBe('no');
});
