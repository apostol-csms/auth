import type { LocationQuery } from 'vue-router'
import { config } from '@/config'
import type { Provider } from '@/types'
import { saveProviderRequest } from './providerRequest'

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

export function startLogin(provider: Provider, query: LocationQuery): void {
  const redirectUri = `${config.apiHost || window.location.origin}/oauth2/code/${provider.provider}`
  const params = new URLSearchParams({
    client_id: provider.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: provider.login_scope,
    state: mintState(),
    // Let the user pick an account even when the provider already has a session.
    prompt: 'select_account',
  })

  saveProviderRequest(query)
  window.location.href = `${provider.auth_uri}?${params}`
}
