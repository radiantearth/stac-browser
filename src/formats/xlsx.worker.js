import { createHandler } from './xlsx.js';

const handle = createHandler();

self.onmessage = async event => {
  self.postMessage(await handle(event.data));
};
