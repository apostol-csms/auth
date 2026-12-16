import { config } from '@/config'

export interface RegistrationDocument {
  code: string
  type: string
  name: string
  required: boolean
  registration: boolean
  edition: string
  language: string
  page?: string | null
}

async function readPublicLegal(path: string, body: object) {
  const response = await fetch(`${config.apiHost}/api/v1/legal/${path}`, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

function isLegalDocument(value: unknown): value is RegistrationDocument {
  if (!value || typeof value !== 'object') return false
  const doc = value as Partial<RegistrationDocument>
  return typeof doc.code === 'string' && typeof doc.type === 'string'
    && typeof doc.name === 'string' && typeof doc.required === 'boolean'
    && typeof doc.registration === 'boolean' && typeof doc.edition === 'string'
    && typeof doc.language === 'string'
}

export async function getRegistrationDocuments(locale: string): Promise<RegistrationDocument[]> {
  const data = await readPublicLegal('current?result_format=array', {
    audience: 'driver',
    language: locale.split('-')[0].toLowerCase(),
  })
  if (!Array.isArray(data) || !data.every(isLegalDocument)) {
    throw new Error('Expected a list of legal documents')
  }
  return data.filter(doc => doc.registration)
}

export function hasConsentMark(doc: RegistrationDocument): boolean {
  return doc.required || (doc.type !== 'policy' && doc.code !== 'license')
}

export function legalPageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !/^https:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return null
  try {
    return new URL(value).href
  } catch {
    return null
  }
}

export async function getRegistrationDocumentText(doc: RegistrationDocument): Promise<string> {
  const data = await readPublicLegal('document', { code: doc.edition, language: doc.language })
  if (data?.edition !== doc.edition || typeof data.text !== 'string' || !data.text.trim()) {
    throw new Error('Expected the text of the requested edition')
  }
  return data.text
}
