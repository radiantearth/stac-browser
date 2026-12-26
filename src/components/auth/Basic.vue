<template>
  <AuthModal :description="description" @submit="submit" @reset="reset">
    <b-form-group label-cols="auto" :label="$t('authentication.user')" label-for="basicUser">
      <b-form-input id="basicUser" type="text" v-model.trim="username" :required="required" />
    </b-form-group>
    <b-form-group label-cols="auto" :label="$t('authentication.password')" label-for="basicPassword">
      <b-form-input id="basicPassword" type="password" v-model.trim="password" :required="required" />
    </b-form-group>
  </AuthModal>
</template>

<script>
import AuthModal from './AuthModal.vue';
import { hasText } from 'stac-js/src/utils.js';
import { mapGetters } from 'vuex';

export default {
  name: 'Basic',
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
      default: null
    }
  },
  emits: ['submit', 'reset'],
  data() {
    return {
      username: '',
      password: '',
      required: true,
      validate: false
    };
  },
  computed: {
    ...mapGetters('auth', ['isLoggedIn'])
  },
  created() {
    if (this.isLoggedIn) {
      this.$emit('submit', null);
    }
    if (hasText(this.credentials) && this.credentials.includes(':')) {
      let parts = this.credentials.split(':', 2);
      this.username = parts[0];
      this.password = parts[1];
      this.required = false;
    }
  },
  methods: {
    reset() {
      this.$emit('reset');
    },
    submit() {
      this.validate = true;
      this.$emit('submit', `${this.username}:${this.password}`);
    }
  }
};
</script>
