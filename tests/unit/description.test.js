// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import Description from '../../src/components/Description.vue';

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
