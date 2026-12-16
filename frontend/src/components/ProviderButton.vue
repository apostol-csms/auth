<template>
  <button type="button" class="btn btn-outline provider-btn" @click="startLogin(provider, route.query)" :disabled="loading">
    <img v-if="provider.icon" class="provider-icon" :src="provider.icon" alt="" width="18" height="18" />
    <span>{{ t('login.withProvider', { name: name }) }}</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { startLogin } from '@/composables/providerLogin'
import type { Provider } from '@/types'

const { t, te } = useI18n()
const route = useRoute()
const props = defineProps<{ provider: Provider; loading?: boolean }>()

// The provider's name in the reader's language when we have it, the backend's
// display_name when we do not. Both halves matter: "Яндекс" is not a
// transliteration a Russian reader should meet as "Yandex", and a provider
// nobody translated yet must still get a button rather than an empty label or a
// raw key. The fallback is also what keeps this screen from needing a rebuild
// when a provider is added — that is the whole point of serving the list.
const name = computed(() => {
  const key = `login.providers.${props.provider.provider}`
  return te(key) ? t(key) : props.provider.display_name
})
</script>

<style scoped>
.provider-btn {
  gap: 0.5rem;
}
.provider-icon {
  flex-shrink: 0;
}
</style>
