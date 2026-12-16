import type { LocationQuery, RouteLocationNormalized } from 'vue-router'
import { applicationQuery } from './useOAuth'

const storageKey = 'auth.pending-provider-request'
const lifetime = 5 * 60 * 1000

export function clearProviderRequest(): void {
  try {
    sessionStorage.removeItem(storageKey)
  } catch {
    // Sign-in still works when browser storage is unavailable.
  }
}

export function saveProviderRequest(query: LocationQuery): void {
  clearProviderRequest()
  const request = applicationQuery(query)
  if (!request) return
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ request, expiresAt: Date.now() + lifetime }))
  } catch {
    // The provider can still sign the user in when storage is unavailable.
  }
}

export function providerReturnSession(route: RouteLocationNormalized): string | null {
  if (route.name !== 'authorize' || Object.keys(route.query).length !== 0) return null
  const fragment = new URLSearchParams(route.hash.slice(1))
  return fragment.get('access_token') ? fragment.get('session') : null
}

export function pendingProviderRequest(): Record<string, string> | undefined {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return

    const { request, expiresAt } = JSON.parse(raw)
    const remaining = expiresAt - Date.now()
    if (remaining > 0 && remaining <= lifetime && request) return applicationQuery(request)
  } catch {
    // Missing or malformed storage leaves no request to resume.
  }
}

export function takeProviderRequest(): Record<string, string> | undefined {
  const request = pendingProviderRequest()
  clearProviderRequest()
  return request
}
