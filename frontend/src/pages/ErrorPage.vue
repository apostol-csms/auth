<template>
  <div class="auth-card">
    <h2>{{ t('error.title') }}</h2>

    <p v-if="errorCode" style="text-align: center; margin-bottom: 0.5rem; font-family: monospace; color: var(--color-text-muted);">
      {{ errorCode }}
    </p>

    <p style="text-align: center; margin-bottom: 1.5rem; color: var(--color-text-muted);">
      {{ errorDescription }}
    </p>

    <div class="auth-footer">
      <router-link :to="{ path: '/login', query: request }" :replace="!!request">{{ t('error.backToLogin') }}</router-link>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { pendingProviderRequest } from '@/composables/providerRequest'

const { t } = useI18n()
const route = useRoute()

// The form takes the request over and the link replaces this entry: Back would
// otherwise reopen this page with nothing left to resume.
const request = pendingProviderRequest()

const errorCode = computed(() => (route.query.code as string) || (route.query.error as string) || '')

const errorDescription = computed(() => {
  const desc = route.query.error_description as string
  if (desc) return decodeURIComponent(desc)
  const error = route.query.error as string
  if (error) return error
  return t('error.generic')
})
</script>
