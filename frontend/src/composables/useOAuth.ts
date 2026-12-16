import type { AuthorizeParams } from '@/types'

export function parseAuthorizeParams(query: Record<string, string>): AuthorizeParams | null {
  const {
    client_id, redirect_uri, response_type, scope, state, access_type, prompt,
    max_age, code_challenge, code_challenge_method,
  } = query
  if (!client_id || !redirect_uri || !response_type) return null
  return {
    client_id, redirect_uri, response_type, scope, state, access_type, prompt,
    max_age, code_challenge, code_challenge_method,
  }
}

export function applicationQuery(query: Record<string, unknown>): Record<string, string> | undefined {
  const strings = Object.fromEntries(
    Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
  const params = parseAuthorizeParams(strings)
  if (!params) return
  return Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
}

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]']

// The shapes of redirect address this screen sends the browser to. This looks at
// the shape only: the client's registered list is the server's.
//
//   https:             any host
//   http:              the loopback interface only (RFC 8252 §7.3)
//   com.example.app:   a private-use scheme in reverse domain name form,
//                      that is, with a period (RFC 8252 §7.1 and §8.4)
export function validateRedirectUri(uri: string): boolean {
  try {
    const { protocol, hostname } = new URL(uri)
    if (protocol === 'https:') return true
    if (protocol === 'http:') return LOOPBACK_HOSTS.includes(hostname)
    return protocol.includes('.')
  } catch {
    return false
  }
}
