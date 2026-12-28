// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { mountViewer } from './helpers.js';
import limits from '../../src/limits.js';
import { acquire } from '../../src/io/media.js';

// Avoids loading the store, which needs the configuration of STAC Browser
vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

vi.mock('../../src/io/media.js', async importOriginal => ({
  ...await importOriginal(),
  acquire: vi.fn(() => Promise.resolve('blob:image')),
  release: vi.fn()
}));

const { default: StructuredViewer } = await import('../../src/components/viewers/StructuredViewer.vue');
const { default: TextViewer } = await import('../../src/components/viewers/TextViewer.vue');
const plugins = (await import('../../viewers.config.js')).default;

const encode = text => new TextEncoder().encode(text);

function mount(component, plugin, text, type) {
  return mountViewer(component, { plugin, bytes: encode(text), asset: { type } });
}

describe('StructuredViewer', () => {
  test('indents XML', async () => {
    const { wrapper } = await mount(StructuredViewer, plugins.XML, '<a><b>1</b></a>', 'application/xml');
    await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
    expect(wrapper.get('.code-scroll').text()).toBe('<a>\n  <b>1</b>\n</a>');
  });

  test('indents JSON and keeps the values as they are', async () => {
    const { wrapper } = await mount(StructuredViewer, plugins.JSON, '{"id":12345678901234567890,"a":[]}', 'application/geo+json');
    await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
    expect(wrapper.get('.code-scroll').text()).toBe('{\n  "id": 12345678901234567890,\n  "a": []\n}');
  });

  test('shows invalid JSON without formatting', async () => {
    const { wrapper } = await mount(StructuredViewer, plugins.JSON, '{"a": 1,, }', 'application/json');
    await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
    expect(wrapper.get('.code-scroll').text()).toBe('{"a": 1,, }');
  });

  test('formats large JSON files up to the limit with a single request', async () => {
    const items = Array.from({ length: 40000 }, (_, i) => `{"id":${i}}`);
    const json = `[${items.join(',')}]`;
    const { wrapper, store } = await mount(StructuredViewer, plugins.JSON, json, 'application/json');
    await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
    expect(store.requests.map(r => r.range)).toEqual([null]);
    expect(wrapper.get('.code-scroll').text()).toMatch(/"id": 39999\n {2}\}\n\]$/);
  });

  test('reads the charset of XML files from the declaration if the response has none', async () => {
    const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><ort>Zürich</ort>';
    const bytes = Uint8Array.from(xml, char => char.charCodeAt(0));
    const { wrapper } = await mountViewer(StructuredViewer, { plugin: plugins.XML, bytes, asset: { type: 'application/xml' } });
    await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
    expect(wrapper.get('.code-scroll').text()).toContain('<ort>Zürich</ort>');
  });

  test('reads UTF-16 XML files with and without byte order mark if the response has no charset', async () => {
    const xml = '<?xml version="1.0" encoding="UTF-16"?><ort>Zürich</ort>';
    const files = [`\uFEFF${xml}`, xml].flatMap(text => {
      const units = Array.from(text, char => char.charCodeAt(0));
      return [
        Uint8Array.from(units.flatMap(unit => [unit & 0xFF, unit >> 8])),
        Uint8Array.from(units.flatMap(unit => [unit >> 8, unit & 0xFF]))
      ];
    });
    for (const bytes of files) {
      // eslint-disable-next-line no-await-in-loop
      const { wrapper } = await mountViewer(StructuredViewer, { plugin: plugins.XML, bytes, asset: { type: 'application/xml' } });
      // eslint-disable-next-line no-await-in-loop
      await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
      expect(wrapper.get('.code-scroll').text()).toBe('<?xml version="1.0" encoding="UTF-16"?>\n<ort>Zürich</ort>');
    }
  });

  test('ends truncated files with a note', async () => {
    const xml = `<a>${'<b>1</b>'.repeat(limits.maxWholeFileBytes / 8 + 10)}</a>`;
    const { wrapper } = await mount(StructuredViewer, plugins.XML, xml, 'application/xml');
    await vi.waitFor(() => expect(wrapper.find('.code').exists()).toBe(true));
    expect(wrapper.get('.code-scroll').text()).not.toContain('fileViewer.truncatedEnd');
    expect(wrapper.get('.file-viewer-content').attributes('style')).toContain('--file-viewer-truncated: "… fileViewer.truncatedEnd"');
  });

  test('shows a note for empty files', async () => {
    const { wrapper } = await mount(StructuredViewer, plugins.JSON, '', 'application/json');
    await vi.waitFor(() => expect(wrapper.find('.file-viewer-empty').exists()).toBe(true));
    expect(wrapper.find('.code').exists()).toBe(false);
  });
});

describe('TextViewer', () => {
  test('shows plain text', async () => {
    const { wrapper } = await mount(TextViewer, plugins.Text, 'Hello <b>world</b>', 'text/plain');
    await vi.waitFor(() => expect(wrapper.find('.file-viewer-text').exists()).toBe(true));
    expect(wrapper.get('.file-viewer-text').text()).toBe('Hello <b>world</b>');
    expect(wrapper.find('b').exists()).toBe(false);
    expect(wrapper.find('.file-viewer-empty').exists()).toBe(false);
  });

  test('renders Markdown', async () => {
    const { wrapper } = await mount(TextViewer, plugins.Markdown, '# Title\n\n[Other](other.md)', 'text/markdown');
    await vi.waitFor(() => expect(wrapper.find('h1').exists()).toBe(true));
    expect(wrapper.get('h1').text()).toBe('Title');
    expect(wrapper.get('a').attributes('href')).toBe('https://stac.example/other.md');
  });

  test('loads images of the catalog in Markdown with the header credentials', async () => {
    const { wrapper } = await mountViewer(TextViewer, {
      plugin: plugins.Markdown,
      bytes: encode('![Image](img.png)'),
      asset: { type: 'text/markdown' },
      extendStore: store => {
        store.state.requestHeaders = { 'X-Key': 'a' };
        store.getters = { isExternalUrl: () => false, getRequestUrl: url => url };
      }
    });
    await vi.waitFor(() => expect(wrapper.get('img').attributes('src')).toBe('blob:image'));
    expect(acquire).toHaveBeenCalledWith(expect.anything(), 'https://stac.example/img.png');
  });

  test('stops at the limit', async () => {
    const text = 'x'.repeat(limits.maxWholeFileBytes + 10);
    const { wrapper } = await mount(TextViewer, plugins.Text, text, 'text/plain');
    await vi.waitFor(() => expect(wrapper.find('.file-viewer-text').exists()).toBe(true));
    expect(wrapper.get('.file-viewer-text').text()).toHaveLength(limits.maxWholeFileBytes);
    expect(wrapper.find('.alert-info').exists()).toBe(true);
    expect(wrapper.get('.file-viewer-content').attributes('style')).toContain('--file-viewer-truncated: "… fileViewer.truncatedEnd"');
  });

  test('shows a note for empty files', async () => {
    const { wrapper } = await mount(TextViewer, plugins.Text, '', 'text/plain');
    await vi.waitFor(() => expect(wrapper.find('.file-viewer-empty').exists()).toBe(true));
    expect(wrapper.get('.file-viewer-empty').text()).toBe('fileViewer.empty');
    expect(wrapper.find('.file-viewer-text').exists()).toBe(false);
  });
});
