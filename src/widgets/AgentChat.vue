<template>
  <div class="stac-agent">
    <button
      v-if="!open" type="button" class="agent-fab btn btn-primary shadow"
      :title="$t('agent.open')" :aria-label="$t('agent.open')" @click="openChat"
    >
      <BIconStars />
      <span class="d-none d-md-inline ms-2">{{ $t('agent.open') }}</span>
    </button>

    <section v-else class="agent-panel shadow-lg" role="dialog" :aria-label="$t('agent.title')">
      <header class="agent-header">
        <BIconStars class="agent-logo" />
        <div class="agent-heading">
          <strong>{{ $t('agent.title') }}</strong>
          <small v-if="contextTitle" class="agent-context" :title="contextTitle">{{ $t('agent.currentPage', { title: contextTitle }) }}</small>
          <small v-else>{{ $t('agent.subtitle') }}</small>
        </div>
        <button type="button" class="btn btn-sm agent-icon-btn" :title="$t('agent.clear')" :aria-label="$t('agent.clear')" :disabled="messages.length === 0" @click="clear">
          <BIconTrash />
        </button>
        <button type="button" class="btn btn-sm agent-icon-btn" :title="$t('agent.close')" :aria-label="$t('agent.close')" @click="open = false">
          <BIconXLg />
        </button>
      </header>

      <div ref="scroller" class="agent-messages" aria-live="polite" @click="onContentClick">
        <div v-if="messages.length === 0" class="agent-intro">
          <p>{{ $t('agent.intro') }}</p>
          <button v-for="example in examples" :key="example" type="button" class="btn btn-sm btn-outline-primary agent-example" @click="send(example)">
            {{ example }}
          </button>
        </div>

        <div v-for="(message, i) in messages" :key="i" class="agent-message" :class="message.role">
          <div v-if="message.role === 'user'" class="agent-bubble">{{ message.content }}</div>
          <template v-else>
            <ul v-if="message.steps.length > 0 && (message.streaming || showSteps[i])" class="agent-steps">
              <li v-for="step in message.steps" :key="step.id" :class="{ failed: step.done && !step.ok }">
                <b-spinner v-if="!step.done" small class="me-1" />
                <BIconCheck2 v-else-if="step.ok" class="me-1 text-success" />
                <BIconExclamationTriangle v-else class="me-1 text-warning" />
                {{ toolLabel(step.name) }}<template v-if="step.summary">: <span class="text-body-secondary">{{ step.summary }}</span></template>
                <code v-if="step.arguments && step.arguments.sql" class="agent-sql">{{ step.arguments.sql }}</code>
              </li>
            </ul>
            <div v-if="message.streaming && !message.content && !message.error" class="agent-status">
              <b-spinner small type="grow" class="me-2" />{{ message.steps.length > 0 ? $t('agent.working') : $t('agent.thinking') }}
            </div>
            <div v-if="message.content" class="agent-answer styled-description" v-html="render(message.content)" />
            <div v-if="message.collections && message.collections.length > 0" class="agent-collections">
              <span class="text-body-secondary me-1">{{ $t('agent.datasets') }}:</span>
              <a v-for="c in message.collections" :key="c.id" :href="c.browser_url" class="badge agent-chip" :title="c.title">{{ c.title }}</a>
            </div>
            <div v-if="message.error" class="agent-error alert alert-warning py-1 px-2 mb-0">{{ message.error }}</div>
            <button
              v-if="!message.streaming && message.steps.length > 0" type="button"
              class="btn btn-link btn-sm p-0 agent-steps-toggle" @click="showSteps[i] = !showSteps[i]"
            >
              <BIconTools class="me-1" />{{ $t('agent.steps', message.steps.length) }}
            </button>
          </template>
        </div>
      </div>

      <form class="agent-input" @submit.prevent="send()">
        <textarea
          ref="input" v-model="input" class="form-control" rows="2"
          maxlength="4000" :placeholder="$t('agent.placeholder')" :aria-label="$t('agent.placeholder')"
          @keydown.enter.exact.prevent="send()"
        />
        <button v-if="busy" type="button" class="btn btn-outline-secondary" :title="$t('agent.stop')" :aria-label="$t('agent.stop')" @click="stop">
          <BIconStopFill />
        </button>
        <button v-else type="submit" class="btn btn-primary" :disabled="!input.trim()" :title="$t('agent.send')" :aria-label="$t('agent.send')">
          <BIconSendFill />
        </button>
      </form>
      <small class="agent-disclaimer text-body-secondary">{{ $t('agent.disclaimer') }}</small>
    </section>
  </div>
</template>

<script>
import { defineComponent } from 'vue';
import { mapState } from 'vuex';
import { renderMarkdown } from './agent-markdown.js';
import BIconStars from '~icons/bi/stars';
import BIconTrash from '~icons/bi/trash';
import BIconXLg from '~icons/bi/x-lg';
import BIconCheck2 from '~icons/bi/check2';
import BIconExclamationTriangle from '~icons/bi/exclamation-triangle';
import BIconTools from '~icons/bi/tools';
import BIconStopFill from '~icons/bi/stop-fill';
import BIconSendFill from '~icons/bi/send-fill';

const STORAGE_KEY = 'stac-browser-agent-chat';
const MAX_HISTORY = 20;

/**
 * Chat with the STAC agent (AI assistant). The agent API is configured with the `agentUrl` option
 * and provides Server-Sent Events at `${agentUrl}/chat/stream`.
 */
export default defineComponent({
  name: 'AgentChat',
  components: {
    BIconStars, BIconTrash, BIconXLg, BIconCheck2, BIconExclamationTriangle, BIconTools, BIconStopFill, BIconSendFill
  },
  data() {
    return {
      open: false,
      input: '',
      messages: [],
      showSteps: {},
      busy: false,
      controller: null
    };
  },
  computed: {
    ...mapState(['agentUrl', 'url', 'data']),
    endpoint() {
      return String(this.agentUrl || '').replace(/\/+$/, '');
    },
    context() {
      return this.url ? { url: this.url } : null;
    },
    contextTitle() {
      if (!this.data?.isCollection) {
        return null;
      }
      return this.data.title || this.data.id;
    },
    examples() {
      const keys = ['rice', 'lpis', 'mining'];
      if (this.contextTitle) {
        keys.unshift('this');
      }
      return keys.map(key => this.$t(`agent.examples.${key}`));
    }
  },
  watch: {
    messages: {
      deep: true,
      handler() {
        this.scrollToBottom();
      }
    },
    open(open) {
      this.persist();
      if (open) {
        this.$nextTick(() => {
          this.scrollToBottom(true);
          this.$refs.input?.focus();
        });
      }
    }
  },
  created() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && Array.isArray(saved.messages)) {
        this.messages = saved.messages;
        this.open = Boolean(saved.open);
      }
    } catch {
      // ignore broken storage
    }
  },
  beforeUnmount() {
    this.stop();
  },
  methods: {
    openChat() {
      this.open = true;
    },
    toolLabel(name) {
      const key = `agent.tools.${name}`;
      return this.$te(key) ? this.$t(key) : name;
    },
    persist() {
      try {
        const messages = this.messages
          .filter(m => !m.streaming)
          .slice(-MAX_HISTORY * 2);
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ open: this.open, messages }));
      } catch {
        // storage full or not available
      }
    },
    clear() {
      this.stop();
      this.messages = [];
      this.showSteps = {};
      this.persist();
      this.$refs.input?.focus();
    },
    stop() {
      if (this.controller) {
        this.controller.abort();
        this.controller = null;
      }
    },
    scrollToBottom(force = false) {
      this.$nextTick(() => {
        const el = this.$refs.scroller;
        if (!el) {
          return;
        }
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        if (force || nearBottom) {
          el.scrollTop = el.scrollHeight;
        }
      });
    },
    history() {
      return this.messages
        .filter(m => (m.role === 'user' || m.role === 'assistant') && m.content && !m.streaming)
        .slice(-MAX_HISTORY)
        .map(m => ({ role: m.role, content: m.content }));
    },
    async send(text = null) {
      const question = (text ?? this.input).trim();
      if (!question || this.busy || !this.endpoint) {
        return;
      }
      this.input = '';
      this.messages.push({ role: 'user', content: question });
      const messages = this.history();
      this.messages.push({ role: 'assistant', content: '', steps: [], collections: [], error: null, streaming: true });
      const reply = this.messages[this.messages.length - 1]; // reactive proxy
      this.scrollToBottom(true);

      this.busy = true;
      const controller = new AbortController();
      this.controller = controller;
      try {
        const response = await fetch(`${this.endpoint}/chat/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({ messages, context: this.context }),
          signal: controller.signal
        });
        if (!response.ok || !response.body) {
          let detail = null;
          try {
            const body = await response.json();
            detail = typeof body.detail === 'string' ? body.detail : (body.error?.message || null);
          } catch {
            // no JSON body
          }
          throw new Error(detail || `HTTP ${response.status}`);
        }
        await this.readEvents(response.body, event => this.handleEvent(reply, event));
      } catch (error) {
        if (error.name === 'AbortError') {
          reply.error = this.$t('agent.stopped');
        }
        else {
          reply.error = this.$t('agent.error', { message: error.message });
        }
      } finally {
        reply.streaming = false;
        if (this.controller === controller) {
          this.controller = null;
        }
        this.busy = false;
        this.persist();
      }
    },
    async readEvents(body, onEvent) {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        // eslint-disable-next-line no-await-in-loop
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let index;
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const data = block.split('\n')
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trim())
            .join('\n');
          if (data) {
            try {
              onEvent(JSON.parse(data));
            } catch (error) {
              console.warn('Invalid agent event', error, data);
            }
          }
        }
      }
    },
    handleEvent(reply, event) {
      switch (event.type) {
        case 'delta':
          reply.content += event.text;
          break;
        case 'reset':
          reply.content = '';
          break;
        case 'tool_call':
          reply.steps.push({ id: event.id, name: event.name, arguments: event.arguments, done: false, ok: null, summary: null });
          break;
        case 'tool_result': {
          const step = reply.steps.find(s => s.id === event.id);
          if (step) {
            Object.assign(step, { done: true, ok: event.ok, summary: event.summary });
          }
          break;
        }
        case 'done':
          reply.content = event.answer || reply.content;
          reply.collections = Array.isArray(event.collections) ? event.collections : [];
          for (const action of event.actions || []) {
            if (action.type === 'navigate') {
              this.navigate(action.url);
            }
          }
          break;
        case 'error':
          reply.error = this.$t('agent.error', { message: event.message });
          break;
      }
    },
    /**
     * Returns the route in this STAC Browser for links to STAC Browser pages
     * (the agent links to the public STAC Browser, e.g. https://stac.iiasa.ac.at/<id>.json).
     */
    toRoute(href) {
      let url;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return null;
      }
      const origins = new Set([window.location.origin]);
      for (const message of this.messages) {
        for (const c of message.collections || []) {
          try {
            origins.add(new URL(c.browser_url).origin);
          } catch {
            // ignore
          }
        }
      }
      if (!origins.has(url.origin) || !url.pathname.endsWith('.json')) {
        return null;
      }
      return url.pathname + url.search + url.hash;
    },
    navigate(href) {
      const route = this.toRoute(href);
      if (route) {
        this.$router.push(route);
        return true;
      }
      return false;
    },
    onContentClick(event) {
      const link = event.target.closest('a[href]');
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      const href = link.getAttribute('href');
      event.preventDefault();
      if (!this.navigate(href)) {
        window.open(href, '_blank', 'noopener,noreferrer');
      }
    },
    render(markdown) {
      return renderMarkdown(markdown);
    }
  }
});
</script>

<style lang="scss">
@import '../theme/variables.scss';

#stac-browser .stac-agent {
  .agent-fab {
    position: fixed;
    right: 1.5rem;
    bottom: 1.5rem;
    z-index: 1040;
    border-radius: 2rem;
    padding: 0.6rem 1.1rem;
    background-color: $iiasa-blue;
    border-color: $iiasa-blue;
    display: flex;
    align-items: center;

    svg {
      width: 1.25rem;
      height: 1.25rem;
    }
  }

  .agent-panel {
    position: fixed;
    right: 1.5rem;
    bottom: 1.5rem;
    z-index: 1040;
    width: min(460px, calc(100vw - 2rem));
    height: min(680px, calc(100vh - 3rem));
    display: flex;
    flex-direction: column;
    background: var(--bs-body-bg);
    color: var(--bs-body-color);
    border: 1px solid var(--bs-border-color);
    border-radius: 0.75rem;
    overflow: hidden;
  }

  .agent-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem;
    background: $iiasa-blue;
    color: #fff;

    .agent-logo {
      width: 1.4rem;
      height: 1.4rem;
      flex-shrink: 0;
    }

    .agent-heading {
      display: flex;
      flex-direction: column;
      flex-grow: 1;
      min-width: 0;
      line-height: 1.2;

      small {
        opacity: 0.85;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }

    .agent-icon-btn {
      color: #fff;
      border: 0;

      &:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.15);
      }
    }
  }

  .agent-messages {
    flex-grow: 1;
    overflow-y: auto;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .agent-intro {
    .agent-example {
      display: block;
      width: 100%;
      text-align: left;
      margin-bottom: 0.4rem;
      white-space: normal;
    }
  }

  .agent-message {
    max-width: 100%;

    &.user {
      align-self: flex-end;
      max-width: 85%;

      .agent-bubble {
        background: $iiasa-blue;
        color: #fff;
        border-radius: 1rem 1rem 0.25rem 1rem;
        padding: 0.45rem 0.8rem;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
    }

    &.assistant {
      align-self: stretch;
    }
  }

  .agent-answer {
    overflow-wrap: anywhere;

    > :last-child {
      margin-bottom: 0;
    }

    p, ul, ol {
      margin-bottom: 0.5rem;
    }

    .table {
      font-size: 0.875rem;
      margin-bottom: 0.5rem;
    }

    pre {
      background: var(--bs-tertiary-bg);
      padding: 0.5rem;
      border-radius: 0.25rem;
      font-size: 0.8rem;
    }
  }

  .agent-steps {
    list-style: none;
    padding: 0.4rem 0.6rem;
    margin: 0 0 0.5rem 0;
    font-size: 0.8rem;
    background: var(--bs-tertiary-bg);
    border-radius: 0.5rem;

    li {
      padding: 0.1rem 0;
    }

    .agent-sql {
      display: block;
      white-space: pre-wrap;
      font-size: 0.75rem;
      margin: 0.1rem 0 0.2rem 1.4rem;
    }
  }

  .agent-status {
    font-size: 0.875rem;
    color: var(--bs-secondary-color);
  }

  .agent-collections {
    margin-top: 0.5rem;
    font-size: 0.8rem;

    .agent-chip {
      margin: 0 0.25rem 0.25rem 0;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-decoration: none;
      border: 1px solid var(--bs-border-color);
      font-weight: normal;
      font-size: 0.8rem;
      padding: 0.3rem 0.5rem;
      color: var(--bs-link-color);
      background: var(--bs-tertiary-bg);

      &:hover {
        color: var(--bs-link-hover-color);
        border-color: var(--bs-link-color);
      }
    }
  }

  .agent-steps-toggle {
    font-size: 0.75rem;
    color: var(--bs-secondary-color);
    text-decoration: none;
    margin-top: 0.25rem;
  }

  .agent-error {
    font-size: 0.875rem;
    margin-top: 0.5rem;
  }

  .agent-input {
    display: flex;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem 0.25rem;
    border-top: 1px solid var(--bs-border-color);

    textarea {
      resize: none;
      font-size: 0.9rem;
    }

    .btn {
      align-self: stretch;
      min-width: 2.75rem;
    }

    .btn-primary {
      background-color: $iiasa-blue;
      border-color: $iiasa-blue;
    }
  }

  .agent-disclaimer {
    display: block;
    padding: 0 0.75rem 0.5rem;
    font-size: 0.7rem;
  }

  @media (max-width: 575px) {
    .agent-panel {
      right: 0;
      bottom: 0;
      width: 100vw;
      height: 100vh;
      height: 100dvh;
      border-radius: 0;
    }

    .agent-fab {
      right: 1rem;
      bottom: 1rem;
    }
  }
}

@media print {
  #stac-browser .stac-agent {
    display: none;
  }
}
</style>
