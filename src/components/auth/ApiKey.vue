<template>
  <AuthModal :description="description" @submit="submit" @reset="reset">
    <b-form-input type="password" v-model.trim="token" :required="required" />
  </AuthModal>
</template>

<script>
import AuthModal from './AuthModal.vue';
import { mapGetters } from 'vuex';

export default {
  name: 'ApiKey',
  components: {
    AuthModal
  },
  props: {
    description: {
      type: String,
      default: null
    },
    credentials: {
      type: String,
      default: ''
    }
  },
  emits: ['submit', 'reset'],
  data() {
    return {
      token: '',
      required: true
    };
  },
  computed: {
    ...mapGetters('auth', ['isLoggedIn'])
  },
  beforeCreate() {
    if (this.isLoggedIn) {
      this.$emit('submit', null);
    }
  },
  created() {
    if (this.credentials) {
      this.token = this.credentials;
      this.required = false;
    }
  },
  methods: {
    reset() {
      this.$emit('reset');
    },
    submit() {
      this.$emit('submit', this.token);
    }
  }
};
</script>
