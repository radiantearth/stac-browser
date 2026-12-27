<template>
  <b-list-group-item button class="auth-method-item flex-column align-items-start" @click="authenticate">
    <div class="d-flex w-100 justify-content-between align-items-center">
      <strong class="me-2">{{ name }}</strong>
    </div>
  </b-list-group-item>
</template>

<script>
export default {
  name: 'AuthSchemeItem',
  props: {
    method: {
      type: Object,
      required: true
    },
    name: {
      type: String,
      required: true
    }
  },
  emits: ['authenticate'],
  methods: {
    authenticate() {
      this.$emit('authenticate', this.method);
    }
  }
};
</script>

<style lang="scss" scoped>
.auth-method-item {
  border-left: 0;
  border-right: 0;

  &:last-of-type {
    border-bottom: 0;
  }
  &:first-of-type {
    border-top: 0;
  }
}
</style>
