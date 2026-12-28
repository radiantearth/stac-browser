import { h } from 'vue';

// Fake of the store that answers the requests of FileSource like a server, optionally with range support
// and without exposing the file size (e.g. due to CORS)
export function fakeStore(bytes, { ranges = true, failRanges = false, exposeSize = true } = {}) {
  const requests = [];
  const store = {
    requests,
    state: {},
    dispatch(action, { link, download, noRetry }) {
      const range = link.headers?.Range ?? null;
      requests.push({ method: link.method, range, download, ...(noRetry ? { noRetry } : {}) });
      if (range && failRanges) {
        // Like a rejected CORS preflight: no response
        throw Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' });
      }
      const headers = new Map();
      let status = 200;
      let body = bytes;
      const match = ranges && range ? range.match(/^bytes=(\d*)-(\d*)$/) : null;
      if (match) {
        const start = match[1] === '' ? Math.max(0, bytes.length - Number(match[2])) : Number(match[1]);
        const end = match[1] !== '' && match[2] !== '' ? Math.min(Number(match[2]) + 1, bytes.length) : bytes.length;
        if (match[1] !== '' && start >= bytes.length) {
          // Unsatisfiable range, e.g. any range from byte 0 of an empty file
          const response = { status: 416, headers: new Map(exposeSize ? [['content-range', `bytes */${bytes.length}`]] : []), data: new Blob([]).stream() };
          throw Object.assign(new Error('Range Not Satisfiable'), { isAxiosError: true, response });
        }
        status = 206;
        body = bytes.slice(start, end);
        if (exposeSize) {
          headers.set('content-range', `bytes ${start}-${end - 1}/${bytes.length}`);
        }
      }
      if (exposeSize) {
        headers.set('content-length', String(body.length));
      }
      return {
        status,
        headers,
        data: link.method === 'HEAD' ? '' : new Blob([body]).stream()
      };
    }
  };
  return store;
}

export const viewerMocks = {
  $t: key => key,
  $te: () => false,
  $n: n => String(n),
  $store: { state: {} }
};

// Renders the content and the footer of the dialog without opening it
const ModalStub = {
  setup(props, { slots }) {
    return () => h('div', [slots.default?.(), slots.footer?.({ close() {} })]);
  }
};

// Mounts a viewer for a file that the fake store serves
export async function mountViewer(component, { plugin, bytes, asset = {}, storeOptions = {}, extendStore = null, href = 'https://stac.example/file' }) {
  const { mount } = await import('@vue/test-utils');
  const store = fakeStore(bytes, storeOptions);
  extendStore?.(store);
  const data = { href, ...asset };
  const wrapper = mount(component, {
    props: { data, plugin: new plugin(data, null, plugin.name), modelValue: true },
    global: {
      mocks: { ...viewerMocks, $store: store },
      stubs: { 'i18n-t': true, BModal: ModalStub, HrefActions: true }
    }
  });
  return { wrapper, store, source: wrapper.vm.source };
}
