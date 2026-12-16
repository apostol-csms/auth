<template>
  <a v-if="page" :id="id" class="document-title" :href="page" target="_blank" rel="noopener noreferrer">
    {{ document.name }}
  </a>
  <template v-else>
    <button :id="id" type="button" class="document-title" @click="open">{{ document.name }}</button>
    <dialog ref="dialog" class="document-dialog" :aria-labelledby="`${id}-heading`">
      <h3 :id="`${id}-heading`">{{ document.name }}</h3>
      <div class="document-body" tabindex="0">
        <p v-if="loading" role="status">{{ t('common.loading') }}</p>
        <template v-else-if="html === null">
          <p class="document-error" role="alert">{{ t('register.legal.documentUnavailable') }}</p>
          <button type="button" class="btn btn-outline" @click="loadText">{{ t('register.legal.retry') }}</button>
        </template>
        <!-- Markdown is rendered with embedded HTML disabled. -->
        <article v-else :lang="document.language" v-html="html" />
      </div>
      <button type="button" class="btn btn-outline" autofocus @click="dialog?.close()">
        {{ t('register.legal.close') }}
      </button>
    </dialog>
  </template>
</template>

<script lang="ts">
import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({ html: false })
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getRegistrationDocumentText, legalPageUrl, type RegistrationDocument } from '@/utils/registrationLegal'

const props = defineProps<{ id: string; document: RegistrationDocument }>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement | null>(null)
const page = computed(() => legalPageUrl(props.document.page))
const loading = ref(false)
const html = ref<string | null>(null)

function open() {
  dialog.value?.showModal()
  if (html.value === null && !loading.value) void loadText()
}

async function loadText() {
  loading.value = true
  try {
    html.value = markdown.render(await getRegistrationDocumentText(props.document))
  } catch {
    html.value = null
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.document-title {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-text);
  font: inherit;
  text-align: start;
  text-decoration: underline;
  text-decoration-color: var(--color-primary);
  text-underline-offset: 0.15em;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.document-dialog[open] {
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 1rem;
  width: min(40rem, calc(100% - 2rem));
  max-height: calc(100dvh - 2rem);
  margin: auto;
  padding: 1rem;
  color: var(--color-text);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
}

.document-dialog::backdrop {
  background: color-mix(in srgb, var(--color-bg) 75%, transparent);
}

.document-dialog h3,
.document-body {
  overflow-wrap: anywhere;
}

.document-body {
  overflow: auto;
}

.document-body :deep(article > * + *) {
  margin-top: 0.75rem;
}

.document-body :deep(ul),
.document-body :deep(ol) {
  padding-inline-start: 1.5rem;
}

.document-body :deep(a) {
  color: inherit;
  text-decoration: underline;
}

.document-body :deep(img) {
  max-width: 100%;
}

.document-error {
  margin-bottom: 0.5rem;
}
</style>
