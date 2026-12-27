<template>
  <div class="styled-description" :class="{compact, inline}" v-html="formatted" />
</template>

<script>
import * as commonmark from 'commonmark';
import { URI } from 'stac-js/src/utils.js';
import { acquire, needsAuthenticatedFetch, release } from '../io/media.js';

export default {
  name: 'Description',
  props: {
    description: {
      type: String,
      default: ''
    },
    compact: {
      type: Boolean,
      default: false
    },
    inline: {
      type: Boolean,
      default: false
    },
    allowHTML: {
      type: Boolean,
      default: false
    },
    baseUrl: {
      type: String,
      default: null
    },
    // Loads images of the catalog with the configured credentials, like AuthImage
    authImages: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      // The URLs currently held in the media cache
      acquired: [],
      run: 0
    };
  },
  computed: {
    formatted: function() {
      return this.markup(this.description);
    }
  },
  mounted() {
    if (this.authImages) {
      // Re-resolve after login/logout
      const { state } = this.$store;
      this.$watch(() => [this.formatted, state.requestHeaders, state.privateQueryParameters, state.globalRequestQueryParameters], this.loadImages, { deep: true, flush: 'post', immediate: true });
    }
  },
  beforeUnmount() {
    this.run++;
    this.acquired.forEach(url => release(this.$store, url));
  },
  methods: {
    markup(text) {
      if (typeof text !== 'string') {
        return '';
      }

      // Parse CommonMark
      let reader = new commonmark.Parser();
      let writer = new commonmark.HtmlRenderer({safe: !this.allowHTML, smart: true});
      const attrs = writer.attrs;
      writer.attrs = function(node) {
        const result = attrs.call(this, node);
        if (node.type === 'link' && !node.destination?.startsWith('#')) {
          result.push(['target', '_blank'], ['rel', 'noopener noreferrer']);
        }
        return result;
      };
      const authNodes = new Set();
      if (this.authImages) {
        // Without src the browser doesn't request the image before it is loaded with credentials
        const image = writer.image;
        writer.image = function(node, entering) {
          if (entering && this.disableTags === 0 && authNodes.has(node)) {
            this.lit('<img data-auth-src="' + this.esc(node.destination) + '" alt="');
            this.disableTags += 1;
            return;
          }
          image.call(this, node, entering);
        };
      }
      let parsed = reader.parse(text);
      if (this.baseUrl || this.authImages) {
        this.resolveUrls(parsed, authNodes);
      }
      return writer.render(parsed);
    },
    resolveUrls(parsed, authNodes) {
      const walker = parsed.walker();
      let event;
      while ((event = walker.next())) {
        const node = event.node;
        // Links within the file (e.g. `#install`) also point to the file, as its headings don't exist in STAC Browser
        if (event.entering && (node.type === 'link' || node.type === 'image') && node.destination) {
          try {
            const uri = URI(node.destination);
            if (this.baseUrl && uri.is('relative')) {
              node.destination = uri.absoluteTo(this.baseUrl).toString();
            }
            // Other protocols stay subject to the safe mode of commonmark
            if (this.authImages && node.type === 'image' && /^https?:/i.test(node.destination)) {
              if (needsAuthenticatedFetch(this.$store, node.destination)) {
                authNodes.add(node);
              }
              else {
                node.destination = this.$store.getters.getRequestUrl(node.destination);
              }
            }
          } catch {
            // Keep invalid URLs as they are
          }
        }
      }
    },
    loadImages() {
      const previous = this.acquired;
      this.acquired = [];
      const run = ++this.run;
      for (const img of this.$el.querySelectorAll('img[data-auth-src]')) {
        const url = img.dataset.authSrc;
        acquire(this.$store, url)
          .then(objectUrl => {
            if (run !== this.run) {
              release(this.$store, url);
              return;
            }
            this.acquired.push(url);
            img.src = objectUrl;
          })
          .catch(() => {
            // Fall back to loading the image directly, like AuthImage
            if (run === this.run) {
              img.src = this.$store.getters.getRequestUrl(url);
            }
          });
      }
      // Released after acquiring so that unchanged images are served from the cache
      previous.forEach(url => release(this.$store, url));
    }
  }
};
</script>

<style lang="scss">
@import '../theme/variables.scss';

#stac-browser .styled-description {
  line-height: $line-height-base;
  overflow-wrap: anywhere;

  img {
    max-width: 100%;
  }

  h1, h2, h3, h4, h5, h6 {
    color: $secondary;
    font-weight: 600;
  }
  h1 {
    font-size: 1.5rem;
  }
  h2 {
    font-size: 1.4rem;
  }
  h3 {
    font-size: 1.3rem;
  }
  h4 {
    font-size: 1.2rem;
  }
  h5 {
    font-size: 1.1rem;
  }
  h6 {
    font-size: 1.0rem;
  }

  &.compact {
    h1, h2, h3, h4, h5, h6 {
      font-weight: 600;
      font-size: 1.1em;
      margin: 0 0 $headings-margin-bottom 0;
    }
    p {
      margin: 0 0 $paragraph-margin-bottom * 0.5 0;
    }
    p:last-child {
      margin-bottom: 0;
    }
    pre {
      max-height: 8rem;
    }
  }

  &.inline {
    display: inline;
    p, pre, code, h1, h2, h3, h4, h5, h6 {
      display: inline;
    }
  }
}
</style>
