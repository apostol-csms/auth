import { ref, readonly } from 'vue'
import { config } from '@/config'
import { useBrandOptional } from '@/composables/useBrand'
import { i18n } from '@/i18n'
import type { WhoAmIResponse } from '@/types'

const session = ref<WhoAmIResponse | null>(null)
const loading = ref(false)

export class AuthRequestError extends Error {
  constructor(message: string, readonly code: string | null) {
    super(message)
  }
}

export function useAuth() {
  // The screen's own OAuth 2.0 client: the signed manifest names it for the
  // installation. The build values apply when the manifest names no client (no
  // `oauth` block, or one without client_id). client_id and scope come from the
  // same source.
  const oauth = useBrandOptional()?.oauth
  const { client_id: clientId, scope } =
    oauth?.client_id ? oauth : { client_id: config.clientId, scope: config.scope }

  /**
   * POST /oauth2/token with grant_type=password
   * Uses credentials: 'include' (cookies).
   * Does NOT store token in JS — relies on HttpOnly cookies.
   */
  async function signIn(username: string, password: string): Promise<void> {
    loading.value = true
    try {
      const resp = await fetch(`${config.apiHost}/oauth2/token`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'password',
          username,
          password,
          access_type: 'offline',
          scope,
          client_id: clientId,
        }),
      })
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}))
        throw new Error(err.error_description || err.error?.message || 'Login failed')
      }
      await getSession()
    } finally {
      loading.value = false
    }
  }

  /** POST /api/v1/sign/out */
  async function signOut(): Promise<void> {
    try {
      await fetch(`${config.apiHost}/api/v1/sign/out`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session: session.value?.userid }),
      })
    } catch {
      // ignore
    } finally {
      session.value = null
    }
  }

  /** GET /api/v1/whoami — check if user is logged in */
  async function getSession(): Promise<WhoAmIResponse | null> {
    try {
      const resp = await fetch(`${config.apiHost}/api/v1/whoami`, {
        credentials: 'include',
      })
      if (!resp.ok) {
        session.value = null
        return null
      }
      const data: WhoAmIResponse = await resp.json()
      session.value = data
      return data
    } catch {
      session.value = null
      return null
    }
  }

  /**
   * POST /oauth2/token with grant_type=client_credentials
   * Returns access_token string (for service-level API calls).
   */
  async function getServiceToken(): Promise<string> {
    const resp = await fetch(`${config.apiHost}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: clientId,
        scope,
      }),
    })
    if (!resp.ok) throw new Error('Failed to get service token')
    const data = await resp.json()
    return data.access_token
  }

  /** POST /oauth2/identifier — check if email/phone/username exists */
  async function checkIdentifier(
    value: string,
  ): Promise<{ exists: boolean; username: string | null }> {
    const token = await getServiceToken()
    const resp = await fetch(`${config.apiHost}/oauth2/identifier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ value }),
    })
    if (!resp.ok) throw new Error('Identifier check failed')
    const data = await resp.json()
    return {
      exists: data.id !== null,
      username: data.username ?? null,
    }
  }

  async function postWithServiceToken(path: string, body: object, fallback: string): Promise<Response> {
    const token = await getServiceToken()
    const resp = await fetch(`${config.apiHost}/api/v2${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    })
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}))
      const code = err?.code ?? err?.error_code ?? err?.error?.error
      throw new AuthRequestError(
        err?.detail || err?.error_description || err?.error?.message || fallback,
        typeof code === 'string' ? code : null,
      )
    }
    return resp
  }

  /** POST /api/v2/user/registration/code — send verification code to email */
  async function requestVerificationCode(email: string): Promise<string> {
    const resp = await postWithServiceToken('/user/registration/code', { email }, 'Failed to send verification code')
    const data = await resp.json()
    return data.ticket
  }

  /** POST /api/v2/user/registration/check — verify code against ticket */
  async function checkRegistrationCode(
    ticket: string,
    code: string,
  ): Promise<{ result: boolean; message: string }> {
    const resp = await postWithServiceToken('/user/registration/check', { ticket, code }, 'Code verification failed')
    return resp.json()
  }

  /** POST /api/v2/sign/up — register new user */
  async function signUp(data: {
    username: string
    password: string
    name: { first: string; last: string }
    email: string
    consents: string[]
  }): Promise<void> {
    await postWithServiceToken('/sign/up', {
      type: 'cpo',
      username: data.username,
      password: data.password,
      name: data.name,
      email: data.email,
      consents: data.consents,
    }, i18n.global.t('error.generic'))
  }

  return {
    session: readonly(session),
    loading: readonly(loading),
    signIn,
    signOut,
    getSession,
    getServiceToken,
    postWithServiceToken,
    checkIdentifier,
    requestVerificationCode,
    checkRegistrationCode,
    signUp,
  }
}
