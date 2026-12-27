import { URI } from 'stac-js/src/utils.js';
import Utils from '../utils';

let id = 0;

export async function loadStreamSaver(pathPrefix) {
  const StreamSaver = (await import('streamsaver-js')).default;
  const uri = URI(window.origin.toString());
  uri.path(`${Utils.removeTrailingSlash(pathPrefix)}/mitm.html`);
  StreamSaver.mitm = uri.toString();
  return StreamSaver;
}

export function saveBlob(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function canSaveStreams() {
  return typeof window !== 'undefined' && window.isSecureContext;
}

/**
 * Saves a stream as file through StreamSaver, without keeping the file in memory.
 * `open()` returns `{ stream, size }`, the size is `null` if unknown.
 * The download is tracked in the store, so that leaving the page asks for confirmation.
 */
export async function saveStream(store, { filename, open, signal, onProgress }) {
  const StreamSaver = await loadStreamSaver(store.state.pathPrefix);
  const { stream, size } = await open();
  let bytes = 0;
  const counted = stream.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.length;
      onProgress(bytes);
      controller.enqueue(chunk);
    }
  }));
  const fileStream = StreamSaver.createWriteStream(filename, size ? { size } : {});
  const href = `file-viewer-download-${id++}`;
  store.commit('startDownload', { href, fileStream });
  try {
    await counted.pipeTo(fileStream, { signal });
  } finally {
    store.commit('finishDownload', href);
  }
}
