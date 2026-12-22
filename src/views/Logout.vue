<template>
  <main class="auth d-flex flex-column">
    <b-alert variant="success" visible>
      <p class="message">{{ $t('authentication.loggedOut') }}</p>
    </b-alert>
  </main>
</template>

<script>
import { defineComponent } from 'vue';

export default defineComponent({
  name: "Logout",
  async created() {
    await this.$store.dispatch("auth/finalizeLogout");
  }
});
</script>

<style lang="scss" scoped>
.message {
  margin-bottom: 0;
}
</style>
