// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from 'vitest';
import { reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import Description from '../../src/components/Description.vue';
import { acquire, release } from '../../src/io/media.js';

vi.mock('../../src/io/media.js', async importOriginal => ({
  ...await importOriginal(),
  acquire: vi.fn(),
  release: vi.fn()
}));

beforeEach(() => vi.clearAllMocks());

test('renders Markdown without raw HTML and resolves relative links and links within the file against the base URL', () => {
  const wrapper = mount(Description, {
    props: {
      description: '# Title\n\n[Other](other.md) [Anchor](#a) ![Image](img/x.png) <script>window.injected = true;</script>\n',
      baseUrl: 'https://stac.example/docs/readme.md'
    }
  });
  expect(wrapper.get('h1').text()).toBe('Title');
  const links = wrapper.findAll('a');
  expect(links[0].attributes()).toEqual({ href: 'https://stac.example/docs/other.md', target: '_blank', rel: 'noopener noreferrer' });
  expect(links[1].attributes()).toEqual({ href: 'https://stac.example/docs/readme.md#a', target: '_blank', rel: 'noopener noreferrer' });
  expect(wrapper.get('img').attributes('src')).toBe('https://stac.example/docs/img/x.png');
  expect(wrapper.find('script').exists()).toBe(false);
});

test('opens links in a new tab, except links within the page', () => {
  const wrapper = mount(Description, { props: { description: '[Other](https://stac.example/other) [Route](#/collections/a)' } });
  const links = wrapper.findAll('a');
  expect(links[0].attributes()).toEqual({ href: 'https://stac.example/other', target: '_blank', rel: 'noopener noreferrer' });
  expect(links[1].attributes()).toEqual({ href: '#/collections/a' });
});

// Store with credentials for the catalog at https://stac.example/
function authStore({ headers = {}, query = '' } = {}) {
  const isExternalUrl = url => !url.startsWith('https://stac.example/');
  return {
    state: { requestHeaders: headers },
    getters: {
      isExternalUrl,
      getRequestUrl: url => (query && !isExternalUrl(url) ? `${url}?${query}` : url)
    }
  };
}

function mountWithImages(store, description = '![A](img/a.png) ![B](https://other.example/b.png)') {
  return mount(Description, {
    props: { description, baseUrl: 'https://stac.example/docs/readme.md', authImages: true },
    global: { mocks: { $store: store } }
  });
}

test('loads images of the catalog through an authenticated request if header credentials are set', async () => {
  let resolve;
  acquire.mockReturnValue(new Promise(r => {
    resolve = r;
  }));
  const store = authStore({ headers: { 'X-Key': 'a' } });
  const wrapper = mountWithImages(store);
  const [catalogImage, externalImage] = wrapper.findAll('img');
  expect(catalogImage.attributes('src')).toBeUndefined();
  expect(externalImage.attributes('src')).toBe('https://other.example/b.png');
  expect(acquire).toHaveBeenCalledTimes(1);
  expect(acquire).toHaveBeenCalledWith(store, 'https://stac.example/docs/img/a.png');

  resolve('blob:a');
  await flushPromises();
  expect(catalogImage.attributes('src')).toBe('blob:a');
});

test('adds query credentials to images of the catalog', () => {
  const wrapper = mountWithImages(authStore({ query: 'key=1' }));
  const [catalogImage, externalImage] = wrapper.findAll('img');
  expect(catalogImage.attributes('src')).toBe('https://stac.example/docs/img/a.png?key=1');
  expect(externalImage.attributes('src')).toBe('https://other.example/b.png');
  expect(acquire).not.toHaveBeenCalled();
});

test('falls back to loading images directly if the authenticated request fails', async () => {
  acquire.mockRejectedValue(new Error('Unauthorized'));
  const wrapper = mountWithImages(authStore({ headers: { 'X-Key': 'a' }, query: 'key=1' }));
  await flushPromises();
  expect(acquire).toHaveBeenCalledTimes(1);
  expect(wrapper.get('img').attributes('src')).toBe('https://stac.example/docs/img/a.png?key=1');
});

test('releases the loaded images when the content changes and on unmount', async () => {
  acquire.mockImplementation((store, url) => Promise.resolve(`blob:${url}`));
  const store = authStore({ headers: { 'X-Key': 'a' } });
  const wrapper = mountWithImages(store, '![A](a.png)');
  await flushPromises();
  expect(wrapper.get('img').attributes('src')).toBe('blob:https://stac.example/docs/a.png');

  await wrapper.setProps({ description: '![C](c.png)' });
  await flushPromises();
  expect(release.mock.calls).toEqual([[store, 'https://stac.example/docs/a.png']]);
  expect(wrapper.get('img').attributes('src')).toBe('blob:https://stac.example/docs/c.png');

  wrapper.unmount();
  expect(release.mock.calls).toEqual([[store, 'https://stac.example/docs/a.png'], [store, 'https://stac.example/docs/c.png']]);
});

test('loads failed images again when the query credentials change, also with fixed header credentials', async () => {
  acquire.mockRejectedValue(new Error('Unauthorized'));
  const state = reactive({ requestHeaders: { 'X-Fixed': 'a' }, privateQueryParameters: {}, globalRequestQueryParameters: {} });
  const store = {
    state,
    getters: {
      isExternalUrl: url => !url.startsWith('https://stac.example/'),
      getRequestUrl: url => {
        const query = new URLSearchParams(state.privateQueryParameters).toString();
        return query ? `${url}?${query}` : url;
      }
    }
  };
  const wrapper = mountWithImages(store, '![A](img/a.png)');
  await flushPromises();
  expect(wrapper.get('img').attributes('src')).toBe('https://stac.example/docs/img/a.png');

  Object.assign(state, { privateQueryParameters: { key: '1' } });
  await flushPromises();
  expect(acquire).toHaveBeenCalledTimes(2);
  expect(wrapper.get('img').attributes('src')).toBe('https://stac.example/docs/img/a.png?key=1');
});
