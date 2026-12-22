// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';
import { mountViewer } from './helpers.js';
import limits from '../../src/limits.js';

// Avoids loading the store, which needs the configuration of STAC Browser
vi.mock('../../src/store/utils.js', () => ({
  getErrorMessage: error => error.message
}));

const { default: TextViewer } = await import('../../src/components/viewers/TextViewer.vue');
const plugins = (await import('../../viewers.config.js')).default;

const encode = text => new TextEncoder().encode(text);

function mount(component, plugin, text, type) {
  return mountViewer(component, { plugin, bytes: encode(text), asset: { type } });
}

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
