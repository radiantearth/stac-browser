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

export function canSaveStreams() {
  return typeof window !== 'undefined' && window.isSecureContext;
}

/**
 * Saves a stream as file through StreamSaver, without keeping the file in memory.
 * `open()` returns the stream or `{ stream, size }`.
 * The download is tracked in the store, so that leaving the page asks for confirmation.
 */
export async function saveStream(store, { filename, size = null, open, signal = null, onProgress = null }) {
  const StreamSaver = await loadStreamSaver(store.state.pathPrefix);
  const opened = await open();
  let stream = opened instanceof ReadableStream ? opened : opened.stream;
  size = opened.size ?? size;
  if (onProgress) {
    let bytes = 0;
    stream = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.length;
        onProgress(bytes);
        controller.enqueue(chunk);
      }
    }));
  }
  const fileStream = StreamSaver.createWriteStream(filename, size ? { size } : {});
  const href = `file-viewer-download-${id++}`;
  store.commit('startDownload', { href, fileStream });
  try {
    await stream.pipeTo(fileStream, signal ? { signal } : {});
  } finally {
    store.commit('finishDownload', href);
  }
}
