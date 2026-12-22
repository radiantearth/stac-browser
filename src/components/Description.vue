<template>
  <div class="styled-description" :class="{compact, inline}" v-html="formatted" />
</template>

<script>
import * as commonmark from 'commonmark';
import { URI } from 'stac-js/src/utils.js';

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
    }
  },
  computed: {
    formatted: function() {
      return this.markup(this.description);
    }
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
      let parsed = reader.parse(text);
      if (this.baseUrl) {
        this.resolveUrls(parsed);
      }
      return writer.render(parsed);
    },
    resolveUrls(parsed) {
      const walker = parsed.walker();
      let event;
      while ((event = walker.next())) {
        const node = event.node;
        // Links within the file (e.g. `#install`) also point to the file, as its headings don't exist in STAC Browser
        if (event.entering && (node.type === 'link' || node.type === 'image') && node.destination) {
          try {
            const uri = URI(node.destination);
            if (uri.is('relative')) {
              node.destination = uri.absoluteTo(this.baseUrl).toString();
            }
          } catch {
            // Keep invalid URLs as they are
          }
        }
      }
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
