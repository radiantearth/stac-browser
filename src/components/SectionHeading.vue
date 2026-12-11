<template>
  <component :is="tag" :id="anchor || undefined" class="section-heading">
    <router-link
      v-if="anchor"
      :to="{ path: $route.path, query: $route.query, hash: `#${anchor}` }"
      @click="onAnchorClick"
    >
      <slot />
    </router-link>
    <slot v-else />
  </component>
</template>

<script>
export default {
  name: 'SectionHeading',
  props: {
    anchor: {
      type: String,
      default: null
    },
    tag: {
      type: String,
      default: 'h2'
    }
  },
  data() {
    return {
      scrollFrame: null,
      trackingAnchor: true,
      layoutObserver: null,
    };
  },
  watch: {
    '$route.hash'() {
      this.trackingAnchor = true;
      this.scrollToAnchor();
    }
  },
  mounted() {
    if (!this.anchor) {
      return;
    }
    this.layoutObserver = new ResizeObserver(() => {
      if (this.trackingAnchor) {
        this.scrollToAnchor();
      }
    });

    const metadataColumn = this.$el.closest('.meta');
    const header = document.querySelector('#stac-browser > header');

    if (metadataColumn) {
      this.layoutObserver.observe(metadataColumn);
    }
    if (header) {
      this.layoutObserver.observe(header);
    }

    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      window.addEventListener(event, this.stopTracking, {
        passive: true,
        capture: true
      });
    }

    this.scrollToAnchor();
  },
  beforeUnmount() {
    cancelAnimationFrame(this.scrollFrame);
    this.layoutObserver?.disconnect();

    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      window.removeEventListener(event, this.stopTracking, true);
    }
  },
  methods: {
    onAnchorClick(event) {
      // Preserve modified clicks, such as Ctrl+click to open a new tab.
      if (
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      this.trackingAnchor = true;
      if (this.$route.hash === `#${this.anchor}`) {
        this.scrollToAnchor();
      }
    },
    scrollToAnchor() {
      cancelAnimationFrame(this.scrollFrame);

      if (!this.anchor || this.$route.hash !== `#${this.anchor}`) {
        return;
      }

      this.scrollFrame = requestAnimationFrame(() => {
        if (this.$route.hash !== `#${this.anchor}`) {
          return;
        }

        const header = document.querySelector('#stac-browser > header');
        let offset = 16;

        if (header) {
          const style = window.getComputedStyle(header);
          if (style.position === 'sticky' || style.position === 'fixed') {
            offset += header.getBoundingClientRect().height;
            offset += Math.max(0, parseFloat(style.top) || 0);
          }
        }

        window.scrollTo({
          top: Math.max(
            0,
            window.scrollY + this.$el.getBoundingClientRect().top - offset
          ),
          behavior: 'instant'
        });
      });
    },
    stopTracking() {
      this.trackingAnchor = false;
      cancelAnimationFrame(this.scrollFrame);
    },
  }
};
</script>