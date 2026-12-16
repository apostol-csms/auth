import type { LocationQuery } from 'vue-router'
import { config } from '@/config'
import type { Provider } from '@/types'
import { saveProviderRequest } from './providerRequest'
import { applicationQuery } from './useOAuth'

const maxRequestBytes = 2048

function mintState(): string {
  const state =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')

  // SameSite=Lax includes the cookie on the provider's top-level return.
  document.cookie = `__Host-OAuthState=${state}; Path=/; Secure; SameSite=Lax; Max-Age=1800`
  return state
}

// When the application itself named the provider, the server answers it if the
// provider returns an error. The server checks this cookie against the client's
// registered addresses and against the sign-in attempt named in `login`.
// Any other start erases what an earlier attempt left.
function storeHintedRequest(login: string, query: LocationQuery, hinted: boolean): void {
  const request = hinted ? applicationQuery(query) : undefined
  let value = ''
  if (request?.response_type === 'code') {
    const { client_id, redirect_uri, state } = request
    const fields = new URLSearchParams({ login, client_id, redirect_uri })
    if (state !== undefined) fields.set('state', state)
    value = fields.toString()
  }
  // The encoded value is ASCII: its length is its size in bytes.
  if (value.length > maxRequestBytes) value = ''
  document.cookie = `__Host-OAuthRequest=${value}; Path=/; Secure; SameSite=Lax; Max-Age=${value ? 1800 : 0}`
}

export function startLogin(provider: Provider, query: LocationQuery, hinted = false): void {
  const state = mintState()
  const redirectUri = `${config.apiHost || window.location.origin}/oauth2/code/${provider.provider}`
  const params = new URLSearchParams({
    client_id: provider.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: provider.login_scope,
    state,
    // Let the user pick an account even when the provider already has a session.
    prompt: 'select_account',
  })

  storeHintedRequest(state, query, hinted)
  saveProviderRequest(query)
  window.location.href = `${provider.auth_uri}?${params}`
}
