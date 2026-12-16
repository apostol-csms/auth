<template>
  <form class="auth-card" @submit.prevent="handleSubmit">
    <h2>{{ t('register.title') }}</h2>

    <!-- Step 1: Email -->
    <template v-if="step === 'email'">
      <div class="form-group">
        <label>{{ t('register.email') }}</label>
        <input
          ref="emailRef"
          v-model="form.email"
          type="email"
          class="form-input"
          :class="{ error: errors.email }"
          autocomplete="email"
          autofocus
        />
        <div v-if="errors.email" class="form-error">{{ errors.email }}</div>
      </div>

      <div v-if="errors.general" class="form-error" style="margin-bottom: 1rem; text-align: center;">
        {{ errors.general }}
      </div>

      <button type="submit" class="btn btn-primary" :disabled="submitting">
        {{ submitting ? t('common.loading') : t('register.sendCode') }}
      </button>
    </template>

    <!-- Step 2: Verification code -->
    <template v-if="step === 'code'">
      <p style="text-align: center; margin-bottom: 1rem; color: var(--color-text-muted); font-size: 0.875rem;">
        {{ t('register.codeSent', { email: form.email }) }}
      </p>

      <div class="form-group">
        <label>{{ t('register.code') }}</label>
        <input
          ref="codeRef"
          v-model="form.code"
          type="text"
          inputmode="numeric"
          maxlength="6"
          class="form-input"
          :class="{ error: errors.code }"
          autocomplete="one-time-code"
        />
        <div v-if="errors.code" class="form-error">{{ errors.code }}</div>
      </div>

      <div v-if="errors.general" class="form-error" style="margin-bottom: 1rem; text-align: center;">
        {{ errors.general }}
      </div>

      <button type="submit" class="btn btn-primary" :disabled="submitting">
        {{ submitting ? t('common.loading') : t('register.verify') }}
      </button>
    </template>

    <!-- Step 3: Details -->
    <template v-if="step === 'details'">
      <div class="form-group">
        <label>{{ t('register.name') }}</label>
        <div style="display: flex; gap: 0.5rem;">
          <input
            ref="firstNameRef"
            v-model="form.firstName"
            type="text"
            class="form-input"
            :class="{ error: errors.firstName }"
            :placeholder="t('register.name')"
            autocomplete="given-name"
          />
          <input
            v-model="form.lastName"
            type="text"
            class="form-input"
            :class="{ error: errors.lastName }"
            autocomplete="family-name"
          />
        </div>
        <div v-if="errors.firstName" class="form-error">{{ errors.firstName }}</div>
      </div>

      <div class="form-group">
        <label>{{ t('register.password') }}</label>
        <input
          v-model="form.password"
          type="password"
          class="form-input"
          :class="{ error: errors.password }"
          autocomplete="new-password"
        />
        <div v-if="errors.password" class="form-error">{{ errors.password }}</div>
      </div>

      <div class="form-group">
        <label>{{ t('register.confirmPassword') }}</label>
        <input
          v-model="form.confirmPassword"
          type="password"
          class="form-input"
          :class="{ error: errors.confirmPassword }"
          autocomplete="new-password"
        />
        <div v-if="errors.confirmPassword" class="form-error">{{ errors.confirmPassword }}</div>
      </div>

      <div v-if="documents === undefined" class="form-group legal-message" role="status">
        {{ t('common.loading') }}
      </div>
      <div v-else-if="documents === null" class="form-group legal-message">
        <p role="alert">{{ t('register.legal.loadFailed') }}</p>
        <button type="button" class="btn btn-outline" @click="loadDocuments">
          {{ t('register.legal.retry') }}
        </button>
      </div>
      <ul v-else-if="documents.length" class="registration-documents">
        <li v-for="(doc, index) in documents" :key="doc.edition" class="registration-document">
          <label v-if="hasConsentMark(doc)" class="consent-target">
            <input
              v-model="checkedEditions"
              :value="doc.edition"
              type="checkbox"
              :required="doc.required"
              :disabled="submitting"
              :aria-labelledby="`${documentsId}-${index}`"
            />
          </label>
          <div>
            <RegistrationDocumentTitle :id="`${documentsId}-${index}`" :document="doc" />
            <span v-if="hasConsentMark(doc)" class="consent-requirement">
              {{ t(doc.required ? 'register.legal.required' : 'register.legal.optional') }}
            </span>
          </div>
        </li>
      </ul>
      <p v-if="consentError" class="form-group legal-message" role="alert">{{ t(consentError) }}</p>
      <div v-if="errors.general" class="form-error" style="margin-bottom: 1rem; text-align: center;">
        {{ errors.general }}
      </div>

      <button type="submit" class="btn btn-primary" :disabled="submitting || !documents">
        {{ submitting ? t('common.loading') : t('register.submit') }}
      </button>
    </template>

    <div class="auth-footer">
      {{ t('register.hasAccount') }}
      <router-link :to="{ path: '/login', query: applicationQuery(route.query) }">{{ t('register.signIn') }}</router-link>
    </div>
  </form>
</template>

<script setup lang="ts">
import { ref, reactive, nextTick, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute } from 'vue-router'
import RegistrationDocumentTitle from '@/components/RegistrationDocumentTitle.vue'
import { AuthRequestError, useAuth } from '@/composables/useAuth'
import { applicationQuery } from '@/composables/useOAuth'
import { getRegistrationDocuments, hasConsentMark, type RegistrationDocument } from '@/utils/registrationLegal'

const { t, locale } = useI18n()
const router = useRouter()
const route = useRoute()
const { checkIdentifier, requestVerificationCode, checkRegistrationCode, signUp, signIn } = useAuth()

const step = ref<'email' | 'code' | 'details'>('email')
const ticket = ref('')
const submitting = ref(false)
const documentsId = useId()
const documents = ref<RegistrationDocument[] | null>()
const checkedEditions = ref<string[]>([])
const consentError = ref('')

const emailRef = ref<HTMLInputElement | null>(null)
const codeRef = ref<HTMLInputElement | null>(null)
const firstNameRef = ref<HTMLInputElement | null>(null)

const form = reactive({
  email: '',
  code: '',
  firstName: '',
  lastName: '',
  password: '',
  confirmPassword: '',
})

const errors = reactive({
  email: '',
  code: '',
  firstName: '',
  lastName: '',
  password: '',
  confirmPassword: '',
  general: '',
})

function clearErrors() {
  errors.email = ''
  errors.code = ''
  errors.firstName = ''
  errors.lastName = ''
  errors.password = ''
  errors.confirmPassword = ''
  errors.general = ''
}

async function handleSubmit() {
  if (submitting.value) return
  clearErrors()

  if (step.value === 'email') {
    await handleEmailStep()
  } else if (step.value === 'code') {
    await handleCodeStep()
  } else {
    await handleDetailsStep()
  }
}

async function handleEmailStep() {
  const email = form.email.trim()
  if (!email) { errors.email = 'Required'; return }

  submitting.value = true
  try {
    const { exists } = await checkIdentifier(email)
    if (exists) {
      errors.email = t('register.emailExists')
      return
    }

    ticket.value = await requestVerificationCode(email)
    step.value = 'code'
    await nextTick()
    codeRef.value?.focus()
  } catch (e: any) {
    errors.general = e.message
  } finally {
    submitting.value = false
  }
}

async function handleCodeStep() {
  const code = form.code.trim()
  if (!code) { errors.code = 'Required'; return }

  submitting.value = true
  try {
    const result = await checkRegistrationCode(ticket.value, code)
    if (!result.result) {
      errors.code = result.message || 'Invalid code'
      return
    }

    step.value = 'details'
    void loadDocuments()
    await nextTick()
    firstNameRef.value?.focus()
  } catch (e: any) {
    errors.general = e.message
  } finally {
    submitting.value = false
  }
}

async function loadDocuments() {
  documents.value = undefined
  checkedEditions.value = []
  try {
    documents.value = await getRegistrationDocuments(locale.value)
  } catch {
    documents.value = null
  }
}

async function handleDetailsStep() {
  if (!documents.value) return
  if (documents.value.some(doc => doc.required && !checkedEditions.value.includes(doc.edition))) {
    consentError.value = 'register.legal.missingConsent'
    return
  }
  if (!form.firstName.trim()) { errors.firstName = 'Required'; return }
  if (!form.password) { errors.password = 'Required'; return }
  if (form.password !== form.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match'
    return
  }

  consentError.value = ''
  submitting.value = true
  try {
    const email = form.email.trim()
    await signUp({
      username: email,
      password: form.password,
      name: { first: form.firstName.trim(), last: form.lastName.trim() },
      email,
      consents: documents.value
        .filter(doc => hasConsentMark(doc) && checkedEditions.value.includes(doc.edition))
        .map(doc => doc.edition),
    })

    await signIn(email, form.password)

    const query = applicationQuery(route.query)
    const returnTo = route.query.return as string
    if (query) {
      router.replace({ path: '/authorize', query })
    } else if (returnTo) {
      router.push(returnTo)
    } else {
      window.location.href = '/'
    }
  } catch (e: unknown) {
    if (e instanceof AuthRequestError && (e.code === 'ERR-400-349' || e.code === 'ERR-400-344')) {
      consentError.value = e.code === 'ERR-400-349'
        ? 'register.legal.missingConsent'
        : 'register.legal.editionChanged'
      void loadDocuments()
    } else {
      errors.general = e instanceof Error ? e.message : t('error.generic')
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.registration-documents {
  display: grid;
  gap: 0.25rem;
  margin-bottom: 1rem;
  list-style: none;
  font-size: 0.875rem;
}

.registration-document {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  padding-block: 0.25rem;
}

.consent-target {
  flex: 0 0 2.75rem;
  display: grid;
  place-items: center;
  min-height: 2.75rem;
  cursor: pointer;
}

.consent-target input {
  width: 1.25rem;
  height: 1.25rem;
  accent-color: var(--color-primary);
  color-scheme: dark;
}

.consent-requirement {
  display: block;
  font-size: 0.8125rem;
}

.legal-message {
  font-size: 0.875rem;
}

.legal-message .btn {
  margin-top: 0.5rem;
}
</style>
