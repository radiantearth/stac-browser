<template>
  <component :is="authComponent" v-bind="authComponentProps" @submit="submit" @reset="reset" />
</template>

<script>
import { mapGetters } from 'vuex';
import { defineAsyncComponent } from 'vue';

export default {
  name: 'Authentication',
  components: {
    ApiKey: defineAsyncComponent(() => import('./auth/ApiKey.vue')),
    Basic: defineAsyncComponent(() => import('./auth/Basic.vue'))
  },
  computed: {
    ...mapGetters('auth', ['method', 'isLoggedIn']),
    authComponent() {
      return this.method.getComponent();
    },
    authComponentProps() {
      return this.method.getComponentProps();
    }
  },
  beforeCreate() {
    if (this.isLoggedIn) {
      this.$store.dispatch('auth/finalizeLogout');
    }
  },
  methods: {
    async reset() {
      await this.$store.dispatch('auth/abortLogin');
    },
    async submit(credentials) {
      await this.$store.dispatch('auth/finalizeLogin', credentials);
    }
  }
};
</script>
