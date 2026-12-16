<template>
  <div class="auth-card">
    <h2>{{ t('consent.title') }}</h2>

    <p style="text-align: center; margin-bottom: 1.25rem; color: var(--color-text-muted);">
      {{ t('consent.description', { app: params.client_id }) }}
    </p>

    <p v-if="scopes.length" style="margin-bottom: 0.5rem; color: var(--color-text-muted); font-size: 0.875rem;">
      {{ t('consent.scopeIntro') }}
    </p>

    <ul style="margin-bottom: 1.5rem; padding-left: 1.25rem; color: var(--color-text-muted); font-size: 0.875rem;">
      <li v-for="scope in scopes" :key="scope">{{ scope }}</li>
      <li v-if="!scopes.length">{{ t('consent.scopeRead') }}</li>
    </ul>

    <div style="display: flex; gap: 0.75rem;">
      <button class="btn btn-outline" @click="handleDeny">
        {{ t('consent.deny') }}
      </button>
      <button class="btn btn-primary" @click="handleAllow">
        {{ t('consent.allow') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { config } from '@/config'
import type { AuthorizeParams } from '@/types'

const { t } = useI18n()

const props = defineProps<{
  params: AuthorizeParams
}>()

// What the user is about to agree to: the scope of the request, shown as it will
// be recorded. The server records consent only for a scope named in the request.
const scopes = computed(() =>
  (props.params.scope ?? '').split(' ').filter((s) => s.length > 0)
)

// Double-submit token for POST /oauth2/consent and /oauth2/deny: the same random
// value goes into a SameSite=Strict __Host- cookie and into the form body, and the
// server accepts the answer when the two match. The cookie belongs to this host
// alone, so the screen and /oauth2/ have to share an origin.
function mintConsentToken(): string {
  const token =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')

  // __Host- forbids a Domain attribute and demands Secure and Path=/, so only this
  // exact host can have set it. Short-lived: ten minutes, a new value per click.
  document.cookie = `__Host-CT=${token}; Path=/; Secure; SameSite=Strict; Max-Age=600`

  return token
}

// Both answers go to the server: "consent" records the consent and returns a code
// to the application, "deny" returns access_denied to it. Only the server knows the
// client's registered addresses, so the page never navigates to redirect_uri itself.
function submitAnswer(action: 'consent' | 'deny') {
  const fields: Record<string, string> = {
    client_id: props.params.client_id,
    redirect_uri: props.params.redirect_uri,
    response_type: props.params.response_type,
    consent_token: mintConsentToken(),
  }
  if (props.params.scope) fields.scope = props.params.scope
  if (props.params.state) fields.state = props.params.state
  if (props.params.access_type) fields.access_type = props.params.access_type
  if (props.params.max_age) fields.max_age = props.params.max_age
  if (props.params.code_challenge) fields.code_challenge = props.params.code_challenge
  if (props.params.code_challenge_method) fields.code_challenge_method = props.params.code_challenge_method

  // A form POST: the server takes the answer from a request body, and the
  // browser follows its redirect to redirect_uri on its own.
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = `${config.apiHost}/oauth2/${action}`

  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }

  document.body.appendChild(form)
  form.submit()
}

const handleAllow = () => submitAnswer('consent')
const handleDeny = () => submitAnswer('deny')
</script>
