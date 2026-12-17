// Minimal RPC over postMessage in both directions: {rpc, method, args} -> {rpc, result | error}, {rpc, abort}.
export class Channel {

  constructor(port) {
    this.port = port;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.running = new Map();
    port.addEventListener('message', event => this.receive(event.data));
    if (typeof port.start === 'function') {
      port.start();
    }
  }

  /**
   * Rejects all pending calls, e.g. if the other side failed.
   */
  rejectAll(error) {
    for (const p of this.pending.values()) {
      p.reject(error);
    }
    this.pending.clear();
  }

  handle(method, fn) {
    this.handlers.set(method, fn);
  }

  call(method, args = [], signal = null) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      if (signal) {
        if (signal.aborted) {
          this.pending.delete(id);
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal.addEventListener('abort', () => {
          if (this.pending.has(id)) {
            this.pending.delete(id);
            this.port.postMessage({ rpc: id, abort: true });
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          }
        }, { once: true });
      }
      this.port.postMessage({ rpc: id, method, args });
    });
  }

  async receive(msg) {
    if (!msg || typeof msg.rpc !== 'number') {
      return;
    }
    if (msg.abort) {
      this.running.get(msg.rpc)?.abort();
      return;
    }
    if (typeof msg.method === 'string') {
      const handler = this.handlers.get(msg.method);
      const controller = new AbortController();
      this.running.set(msg.rpc, controller);
      try {
        if (!handler) {
          throw new Error(`Unknown method ${msg.method}`);
        }
        const result = await handler(...msg.args, controller.signal);
        this.port.postMessage({ rpc: msg.rpc, result });
      } catch (error) {
        this.port.postMessage({ rpc: msg.rpc, error: { message: String(error?.message || error), name: error?.name } });
      } finally {
        this.running.delete(msg.rpc);
      }
      return;
    }
    const p = this.pending.get(msg.rpc);
    if (!p) {
      return;
    }
    this.pending.delete(msg.rpc);
    if (msg.error) {
      const error = new Error(msg.error.message);
      error.name = msg.error.name || 'Error';
      p.reject(error);
    }
    else {
      p.resolve(msg.result);
    }
  }

}
