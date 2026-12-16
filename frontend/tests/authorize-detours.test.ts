import assert from 'node:assert/strict'
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test, type TestContext } from 'node:test'
import { chromium, type Browser, type Page, type Route } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { canonicalizeBytes } from '../src/utils/canonical'

const application = {
  client_id: 'native-app',
  redirect_uri: 'https://client.example.test/callback?source=app',
  response_type: 'code',
  scope: 'read write',
  state: 'app+state=/&',
  access_type: 'offline',
  prompt: 'consent',
  max_age: '0',
  code_challenge: 'a'.repeat(43),
  code_challenge_method: 'S256',
}

const providerOrigin = 'https://provider.example.test'
const sessionCode = 'provider-session'
const successFragment = '#access_token=test-token&token_type=Bearer&session=' + sessionCode

function signedManifest() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const payload = { jti: 'test-license', brand: { code: 'example', name: 'Example' } }
  const licenseSignature = sign(null, canonicalizeBytes(payload), privateKey)
  const seed = createHash('sha256').update(licenseSignature).update('manifest-sign-v1').digest()
  const manifestKey = createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
    format: 'der',
    type: 'pkcs8',
  })
  const manifest = { license_id: payload.jti, brand_code: payload.brand.code }
  const manifestSignature = sign(null, canonicalizeBytes(manifest), manifestKey)
  return {
    pem: publicKey.export({ format: 'pem', type: 'spki' }),
    body: {
      license: { payload, signature: licenseSignature.toString('base64') },
      manifest: { manifest, signature: manifestSignature.toString('base64') },
    },
  }
}

let server: ViteDevServer
let browser: Browser
let origin: string
let cacheDir: string

before(async () => {
  const fixture = signedManifest()
  cacheDir = await mkdtemp(join(tmpdir(), 'auth-browser-'))
  server = await createServer({
    cacheDir,
    server: { host: 'localhost', port: 0, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
      name: 'auth-test-endpoints',
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          const url = new URL(req.url!, origin)
          const cookies = req.headers.cookie ?? ''
          const json = (data: unknown, status = 200) => {
            res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
          }
          const redirect = (location: string) => res.writeHead(302, { Location: location }).end()
          switch (url.pathname) {
            case '/platform-pubkey.pem':
              return res.end(fixture.pem)
            case '/api/v1/manifest':
              return json(fixture.body)
            case '/oauth2/authorize':
              return redirect('/login' + url.search)
            case '/oauth2/providers':
              return json([{
                provider: 'example',
                display_name: 'Example',
                auth_uri: providerOrigin + '/authorize',
                client_id: 'provider-client',
                login_scope: 'openid email',
              }])
            case '/oauth2/code/example': {
              const state = url.searchParams.get('state')
              if (!state || !cookies.split(/; */).includes('__Host-OAuthState=' + state)) {
                return redirect('/error?error=access_denied')
              }
              const error = url.searchParams.get('error')
              if (error) return redirect('/error?' + new URLSearchParams({ code: '400', error }))
              const identity = url.searchParams.get('identity') === 'foreign' ? 'foreign' : 'active'
              res.setHeader('Set-Cookie', [
                `test_session=${identity}; Path=/; HttpOnly; SameSite=Lax`,
                '__Host-OAuthState=; Path=/; Secure; SameSite=Lax; Max-Age=0',
              ])
              return redirect('/authorize' + successFragment)
            }
            case '/api/v1/whoami':
              return cookies.includes('test_session=')
                ? json({ username: 'example', session: {
                  code: cookies.includes('test_session=foreign') ? 'different-session' : sessionCode,
                } })
                : json({}, 401)
            case '/oauth2/token': {
              const chunks = []
              for await (const chunk of req) chunks.push(chunk)
              const body = JSON.parse(Buffer.concat(chunks).toString())
              if (body.grant_type === 'password') {
                res.setHeader('Set-Cookie', 'test_session=active; Path=/; HttpOnly; SameSite=Lax')
              }
              return json({ access_token: 'test-token' })
            }
            case '/oauth2/deny': {
              const chunks = []
              for await (const chunk of req) chunks.push(chunk)
              const body = new URLSearchParams(Buffer.concat(chunks).toString())
              const refuse = (code: string, error: string) =>
                redirect('/error?' + new URLSearchParams({ code, error }))
              if (req.method !== 'POST' || body.get('redirect_uri') !== application.redirect_uri) {
                return refuse('400', 'invalid_request')
              }
              const token = body.get('consent_token')
              if (!token || !cookies.split(/; */).includes('__Host-CT=' + token)) {
                return refuse('403', 'access_denied')
              }
              const answer = new URL(application.redirect_uri)
              answer.searchParams.set('error', 'access_denied')
              answer.searchParams.set('error_description', 'The user denied the request.')
              if (body.get('state')) answer.searchParams.set('state', body.get('state')!)
              return redirect(answer.href)
            }
            case '/oauth2/identifier':
              return json({ id: null })
            case '/api/v2/user/registration/code':
            case '/api/v2/user/password/recovery':
              return json({ ticket: 'example-ticket' })
            case '/api/v2/user/registration/check':
            case '/api/v2/user/security/answer':
            case '/api/v2/user/password/reset':
            case '/api/v2/sign/up':
              return json({ result: true })
            case '/api/v1/legal/current':
              return json([])
            default:
              return next()
          }
        })
      },
    }],
  })
  await server.listen(0)
  const { port } = server.httpServer!.address() as AddressInfo
  origin = 'http://localhost:' + port
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  await server?.close()
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true })
})

async function openPage(t: TestContext) {
  const context = await browser.newContext({ locale: 'en' })
  context.setDefaultTimeout(8_000)
  t.after(() => context.close())
  await context.route(providerOrigin + '/**', route => route.fulfill({ body: 'Example provider' }))
  return context.newPage()
}

async function startApplication(page: Page, provider?: string) {
  const query = new URLSearchParams(application)
  if (provider !== undefined) query.set('provider', provider)
  await page.goto(origin + '/oauth2/authorize?' + query)
}

async function startProvider(page: Page) {
  await page.locator('.provider-btn').click()
  return providerCallback(page)
}

async function providerCallback(page: Page) {
  await page.waitForURL(providerOrigin + '/authorize?**')
  const params = new URL(page.url()).searchParams
  const state = params.get('state')!
  assert.match(state, /^[0-9a-f-]+$/i)
  assert.notEqual(state, application.state)
  const cookie = (await page.context().cookies(origin)).find(item => item.name === '__Host-OAuthState')
  assert.equal(cookie?.value, state)
  assert.deepEqual(Object.fromEntries(params), {
    client_id: 'provider-client',
    redirect_uri: origin + '/oauth2/code/example',
    response_type: 'code',
    scope: 'openid email',
    state,
    prompt: 'select_account',
  })
  return params.get('redirect_uri')! + '?' + new URLSearchParams({ code: 'provider-code', state })
}

async function expectConsent(page: Page) {
  await page.waitForURL(url => url.pathname === '/authorize' || url.pathname === '/error' || url.pathname === '/login')
  const url = new URL(page.url())
  assert.equal(url.pathname + (url.pathname === '/error' ? url.search : ''), '/authorize')
  assert.equal(url.hash, '')
  assert.deepEqual(Object.fromEntries(url.searchParams), application)
  await page.route(origin + '/oauth2/consent', route => route.fulfill({ body: 'Consent received' }))
  const [request] = await Promise.all([
    page.waitForRequest(origin + '/oauth2/consent'),
    page.locator('.auth-card button.btn-primary').click(),
  ])
  const fields = new URLSearchParams(request.postData()!)
  assert.ok(fields.get('consent_token'))
  fields.delete('consent_token')
  const expected = new URLSearchParams(application)
  expected.delete('prompt')
  assert.deepEqual(Object.fromEntries(fields), Object.fromEntries(expected))
}

async function expectInvalidRequest(page: Page) {
  await page.locator('.auth-card p').first().waitFor({ state: 'visible' })
  const { pathname, search } = new URL(page.url())
  assert.equal(pathname + search, '/error?error=invalid_request')
  assert.equal(await page.locator('.auth-footer a').getAttribute('href'), '/login')
}

async function follow(page: Page, path: string) {
  await page.locator('a[href="' + path + '"], a[href^="' + path + '?"]').click()
  await page.waitForURL(url => url.pathname === path)
}

async function enterVerificationCode(page: Page) {
  await page.locator('input[type=email]').fill('person@example.test')
  await page.locator('button[type=submit]').click()
  await page.locator('input[autocomplete=one-time-code]').fill('123456')
  await page.locator('button[type=submit]').click()
}

async function fillPasswordPair(page: Page) {
  for (const index of [0, 1]) {
    await page.locator('input[type=password]').nth(index).fill('example password')
  }
}

async function signIn(page: Page) {
  await page.locator('input[autocomplete=username]').fill('example')
  await page.locator('input[autocomplete=current-password]').fill('example password')
  await page.locator('button[type=submit]').click()
}

const browserTest = { timeout: 30_000 }

async function expectLoginForm(page: Page, query: URLSearchParams) {
  await page.waitForURL(url => url.pathname === '/login' && !url.searchParams.has('provider'))
  assert.deepEqual([...new URL(page.url()).searchParams], [...query])
  await page.locator('input[autocomplete=username]').fill('example')
  await page.locator('input[autocomplete=current-password]').waitFor()
  assert.equal(new URL(page.url()).pathname, '/login')
}

async function expectProviderHintRefused(page: Page, query: URLSearchParams) {
  const providerRequests: string[] = []
  page.on('request', request => {
    if (request.url().startsWith(providerOrigin + '/')) providerRequests.push(request.url())
  })
  await page.goto(origin + '/login?' + query)
  query.delete('provider')
  await expectLoginForm(page, query)
  assert.deepEqual(providerRequests, [])
  const cookies = await page.context().cookies(origin)
  assert.ok(!cookies.some(cookie => cookie.name === '__Host-OAuthState'))
}

test('opens the requested provider and continues the application request', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page, 'example')
  await page.goto(await providerCallback(page))
  await page.waitForURL(url => url.pathname === '/error' || !url.hash)
  await expectConsent(page)
})

for (const field of ['client_id', 'redirect_uri', 'response_type']) {
  test(`keeps the sign-in form when the request has no ${field}`, browserTest, async t => {
    const page = await openPage(t)
    const query = new URLSearchParams({ ...application, provider: 'example' })
    query.delete(field)
    await expectProviderHintRefused(page, query)
  })
}

test('keeps the sign-in form when the provider is absent from the list', browserTest, async t => {
  const page = await openPage(t)
  await expectProviderHintRefused(page, new URLSearchParams({ ...application, provider: 'unknown' }))
  await page.locator('.provider-btn').waitFor()
})

test('keeps the sign-in form when the provider hint is empty', browserTest, async t => {
  const page = await openPage(t)
  await expectProviderHintRefused(page, new URLSearchParams({ ...application, provider: '' }))
})

test('keeps the sign-in form when the provider hint is repeated', browserTest, async t => {
  const page = await openPage(t)
  const query = new URLSearchParams({ ...application, provider: 'example' })
  query.append('provider', 'example')
  await expectProviderHintRefused(page, query)
})

test('keeps the sign-in form when the provider list fails to load', browserTest, async t => {
  const page = await openPage(t)
  let listRequested = false
  await page.route(origin + '/oauth2/providers', route => {
    listRequested = true
    return route.abort()
  })
  await expectProviderHintRefused(page, new URLSearchParams({ ...application, provider: 'example' }))
  assert.ok(listRequested)
  assert.equal(await page.locator('.provider-btn').count(), 0)
})

test('keeps the sign-in form when the provider list returns an error status', browserTest, async t => {
  const page = await openPage(t)
  await page.route(origin + '/oauth2/providers', async route => {
    const response = await route.fetch()
    assert.ok(response.ok())
    await route.fulfill({ response, status: 503 })
  })
  await expectProviderHintRefused(page, new URLSearchParams({ ...application, provider: 'example' }))
  assert.equal(await page.locator('.provider-btn').count(), 0)
})

async function holdRequest(page: Page, url: string) {
  const { promise, resolve } = Promise.withResolvers<Route>()
  await page.route(url, route => { resolve(route) })
  return { request: promise }
}

test('shows loading without mounting the form while resolving a provider hint', browserTest, async t => {
  const page = await openPage(t)
  const list = await holdRequest(page, origin + '/oauth2/providers')
  await startApplication(page, 'unknown')
  const request = await list.request
  await page.locator('.auth-card').waitFor()
  assert.equal(await page.locator('form.auth-card input').count(), 0)
  assert.equal(await page.getByRole('status').innerText(), 'Loading...')
  await request.fulfill({ response: await request.fetch() })
  await expectLoginForm(page, new URLSearchParams(application))
})

test('shows the form at five seconds and ignores a late provider match', browserTest, async t => {
  const page = await openPage(t)
  const now = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({ time: now })
  await page.clock.pauseAt(new Date(now.getTime() + 1000))
  const list = await holdRequest(page, origin + '/oauth2/providers')
  await startApplication(page, 'example')
  const request = await list.request
  await page.locator('.auth-card').waitFor()

  await page.clock.runFor(4_999)
  assert.equal(new URL(page.url()).searchParams.get('provider'), 'example')
  await page.clock.runFor(1)
  await expectLoginForm(page, new URLSearchParams(application))

  await request.fulfill({ response: await request.fetch() })
  await page.locator('.provider-btn').waitFor()
  assert.equal((await page.context().cookies(origin)).some(cookie => cookie.name === '__Host-OAuthState'), false)
})

test('shows the ordinary sign-in form while loading providers without a hint', browserTest, async t => {
  const page = await openPage(t)
  const list = await holdRequest(page, origin + '/oauth2/providers')
  await startApplication(page)
  const request = await list.request
  await expectLoginForm(page, new URLSearchParams(application))
  assert.equal(await page.getByRole('status').count(), 0)
  assert.equal(await page.locator('.provider-btn').count(), 0)
  await request.fulfill({ response: await request.fetch() })
  await page.locator('.provider-btn').waitFor()
})

test('restores the form when pageshow reports a cached page', browserTest, async t => {
  const page = await openPage(t)
  // Keep the outgoing document alive so it can receive the restoration event.
  const provider = await holdRequest(page, providerOrigin + '/**')
  const query = new URLSearchParams({ ...application, provider: 'example' })
  await page.goto(origin + '/login?' + query, { waitUntil: 'commit' })
  const request = await provider.request
  await request.fulfill({ status: 204 })
  const password = page.locator('input[autocomplete=current-password]')
  assert.equal(new URL(page.url()).searchParams.has('provider'), false)
  assert.equal(await password.count(), 0)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })))
  assert.equal(await password.count(), 0)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await password.waitFor()
})

test('Back from the automatically opened provider shows the sign-in form', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page, 'example')
  await providerCallback(page)
  await page.goBack()
  await expectLoginForm(page, new URLSearchParams(application))
  // The same provider is still available when explicitly chosen after Back.
  await startProvider(page)
})

async function requestCookie(page: Page) {
  return (await page.context().cookies(origin)).find(item => item.name === '__Host-OAuthRequest')
}

async function startHinted(page: Page, request: Record<string, string>) {
  await page.goto(origin + '/login?' + new URLSearchParams({ ...request, provider: 'example' }))
  return new URL(await providerCallback(page)).searchParams.get('state')!
}

test('stores the application request for the server when the hint opens the provider', browserTest, async t => {
  const page = await openPage(t)
  const startedAt = Date.now() / 1000
  const login = await startHinted(page, application)
  const cookie = await requestCookie(page)
  assert.ok(cookie)
  const { client_id, redirect_uri, state } = application
  assert.deepEqual([...new URLSearchParams(cookie.value)], Object.entries({ login, client_id, redirect_uri, state }))
  const { domain, path, secure, sameSite, expires } = cookie
  assert.deepEqual({ domain, path, secure, sameSite }, { domain: 'localhost', path: '/', secure: true, sameSite: 'Lax' })
  assert.ok(Math.abs(expires - startedAt - 1800) < 30, `expires in ${expires - startedAt} s`)
})

test('stores no state for an application that sent none', browserTest, async t => {
  const page = await openPage(t)
  const { state: _, ...request } = application
  await startHinted(page, request)
  const cookie = await requestCookie(page)
  assert.ok(cookie)
  assert.deepEqual([...new URLSearchParams(cookie.value).keys()], ['login', 'client_id', 'redirect_uri'])
})

test('the provider button erases the request stored by a hint', browserTest, async t => {
  const page = await openPage(t)
  await startHinted(page, application)
  assert.ok(await requestCookie(page))
  await page.goBack()
  await startProvider(page)
  assert.equal(await requestCookie(page), undefined)
})

test('stores no request for a response type other than code', browserTest, async t => {
  const page = await openPage(t)
  await startHinted(page, application)
  assert.ok(await requestCookie(page))
  await startHinted(page, { ...application, response_type: 'code token' })
  assert.equal(await requestCookie(page), undefined)
})

test('stores a request of 2048 bytes and none longer', browserTest, async t => {
  const page = await openPage(t)
  const { client_id, redirect_uri } = application
  const login = '0'.repeat(36)
  const spare = 2048 - new URLSearchParams({ login, client_id, redirect_uri, state: '' }).toString().length
  await startHinted(page, { ...application, state: 's'.repeat(spare) })
  assert.equal((await requestCookie(page))?.value.length, 2048)
  await startHinted(page, { ...application, state: 's'.repeat(spare + 1) })
  assert.equal(await requestCookie(page), undefined)
})

async function cancelAtProvider(page: Page, callback: string) {
  const url = new URL(callback)
  url.searchParams.delete('code')
  url.searchParams.set('error', 'access_denied')
  await page.goto(url.href)
  await page.locator('.auth-footer a').waitFor()
  assert.equal(new URL(page.url()).pathname, '/error')
}

for (const provider of ['example', undefined]) {
  test(`returns from the error page to the same request after the ${provider ? 'hint' : 'button'}`, browserTest, async t => {
    const page = await openPage(t)
    await startApplication(page, provider)
    await cancelAtProvider(page, provider ? await providerCallback(page) : await startProvider(page))
    await page.reload()
    await follow(page, '/login')
    await expectLoginForm(page, new URLSearchParams(application))
    await signIn(page)
    await page.waitForURL(url => url.pathname !== '/login')
    await expectConsent(page)
  })
}

test('Back from the form does not reopen the error page', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  await cancelAtProvider(page, await startProvider(page))
  await follow(page, '/login')
  await page.goBack()
  assert.ok(page.url().startsWith(providerOrigin + '/authorize?'), page.url())
})

test('the error page does not pick up an expired request', browserTest, async t => {
  const page = await openPage(t)
  const startedAt = Date.now()
  await page.clock.setFixedTime(startedAt)
  await startApplication(page)
  const callback = await startProvider(page)
  await page.clock.setFixedTime(startedAt + 5 * 60 * 1000 + 1)
  await cancelAtProvider(page, callback)
  assert.equal(await page.locator('.auth-footer a').getAttribute('href'), '/login')
})

test('the error page keeps the plain sign-in link without an application', browserTest, async t => {
  const page = await openPage(t)
  await page.goto(origin + '/login')
  await cancelAtProvider(page, await startProvider(page))
  assert.equal(await page.locator('.auth-footer a').getAttribute('href'), '/login')
})

test('continues an application request after provider sign-in', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  const callback = await startProvider(page)
  await page.goto(callback)
  await page.waitForURL(url => url.pathname === '/error' || !url.hash)
  await expectConsent(page)
})

test('consumes the provider request once', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  await page.goto(await startProvider(page))
  await page.waitForURL(url => url.pathname === '/authorize' && !url.hash)
  await page.goto(origin + '/authorize' + successFragment)
  await expectInvalidRequest(page)
})

test('ignores an expired provider request', browserTest, async t => {
  const page = await openPage(t)
  const startedAt = Date.now()
  await page.clock.setFixedTime(startedAt)
  await startApplication(page)
  const callback = await startProvider(page)
  await page.clock.setFixedTime(startedAt + 5 * 60 * 1000 + 1)
  await page.goto(callback)
  await expectInvalidRequest(page)
})

test('ignores the request when the provider return names a different session', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  const callback = await startProvider(page)
  await page.goto(callback + '&identity=foreign')
  await expectInvalidRequest(page)
})

test('keeps the pending request in the tab that started sign-in', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  const callback = await startProvider(page)
  const otherTab = await page.context().newPage()
  await otherTab.goto(callback)
  await expectInvalidRequest(otherTab)
})

test('discards an abandoned request when a new sign-in starts', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  const callback = await startProvider(page)
  await page.goto(origin + '/login')
  await page.locator('input[autocomplete=username]').waitFor()
  await page.goto(callback)
  await expectInvalidRequest(page)
})

test('keeps sign-in without an application on its ordinary routes', browserTest, async t => {
  const page = await openPage(t)
  await page.goto(origin + '/login')
  await page.locator('a[href="/recover"]').waitFor()
  await page.locator('a[href="/register"]').waitFor()
  await page.goto(await startProvider(page))
  await expectInvalidRequest(page)

  await page.goto(origin + '/login?return=/debug')
  await signIn(page)
  await page.waitForURL(origin + '/debug')
})

test('leaves a new application request in place of an abandoned provider request', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  const callback = await startProvider(page)
  await page.context().addCookies([{ name: 'test_session', value: 'active', url: origin, httpOnly: true }])
  const next = { ...application, client_id: 'another-app' }
  await page.goto(origin + '/authorize?' + new URLSearchParams(next))
  await page.locator('.auth-card button.btn-primary').waitFor()
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), next)
  await page.goto(callback)
  await expectInvalidRequest(page)
})

test('preserves the request when returning from the registration form', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  await follow(page, '/register')
  await follow(page, '/login')
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), application)
})

test('continues the request after registration and automatic sign-in', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  await follow(page, '/register')
  await enterVerificationCode(page)
  await page.locator('input[autocomplete=given-name]').fill('Example')
  await fillPasswordPair(page)
  await page.locator('button[type=submit]').click()
  await expectConsent(page)
})

test('continues the request after password reset and sign-in', browserTest, async t => {
  const page = await openPage(t)
  await startApplication(page)
  await follow(page, '/recover')
  await enterVerificationCode(page)
  await fillPasswordPair(page)
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=password]').first().waitFor({ state: 'detached' })
  await follow(page, '/login')
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), application)
  await signIn(page)
  await page.waitForURL(url => url.pathname !== '/login')
  await expectConsent(page)
})

const signInCases = [
  ['secret', true],
  ['login secret', true],
  ['secret,consent', true],
  ['login', false],
  [undefined, false],
] as const

for (const [prompt, passwordOnly] of signInCases) {
  test(`offers ${passwordOnly ? 'only the password form' : 'every way in'} for prompt ${prompt}`, browserTest, async t => {
    const page = await openPage(t)
    let providerRequests = 0
    page.on('request', request => {
      if (request.url().endsWith('/oauth2/providers')) providerRequests++
    })
    const query = new URLSearchParams(application)
    if (prompt === undefined) query.delete('prompt')
    else query.set('prompt', prompt)
    await page.goto(origin + '/login?' + query)
    await page.locator('input[autocomplete=username]').waitFor()
    if (!passwordOnly) await page.locator('.provider-btn').waitFor()
    await page.waitForLoadState('networkidle')

    const count = passwordOnly ? 0 : 1
    assert.equal(await page.locator('input[autocomplete=current-password]').count(), 1)
    assert.equal(await page.locator('button[type=submit]').count(), 1)
    assert.equal(providerRequests, count, 'provider list requests')
    assert.equal(await page.locator('.provider-btn').count(), count, 'provider buttons')
    assert.equal(await page.locator('.divider').count(), count, 'divider')
    assert.equal(await page.locator('a[href^="/recover"]').count(), count, 'recovery link')
    assert.equal(await page.locator('a[href^="/register"]').count(), count, 'registration link')
  })
}

for (const prompt of ['secret', 'login secret']) {
  for (const entry of ['/oauth2/authorize', '/authorize']) {
    test(`returns the code request after a password sign-in from ${entry} with prompt ${prompt}`, browserTest, async t => {
      const page = await openPage(t)
      const request = { ...application, prompt }
      await page.goto(origin + entry + '?' + new URLSearchParams(request))
      await page.waitForURL(url => url.pathname === '/login')
      await signIn(page)
      await page.waitForURL(url => url.pathname === '/authorize')
      const carried = new URL(page.url()).searchParams
      carried.delete('return')
      assert.deepEqual(Object.fromEntries(carried), request)

      await page.route(origin + '/oauth2/consent', route => route.fulfill({ body: 'Consent received' }))
      const [consent] = await Promise.all([
        page.waitForRequest(origin + '/oauth2/consent'),
        page.locator('.auth-card button.btn-primary').click(),
      ])
      const fields = new URLSearchParams(consent.postData()!)
      assert.equal(fields.get('response_type'), 'code')
      assert.equal(fields.get('state'), application.state)
    })
  }
}

test('consumes a provider hint but keeps the password form for the secret prompt', browserTest, async t => {
  const page = await openPage(t)
  let listRequested = false
  page.on('request', request => {
    if (request.url().endsWith('/oauth2/providers')) listRequested = true
  })
  await expectProviderHintRefused(page,
    new URLSearchParams({ ...application, prompt: 'secret', provider: 'example' }))
  assert.equal(listRequested, false)
})

async function denyRequest(t: TestContext, request: Record<string, string>) {
  const page = await openPage(t)
  await page.context().addCookies([{ name: 'test_session', value: 'active', url: origin, httpOnly: true }])
  await page.goto(origin + '/authorize?' + new URLSearchParams(request))
  const deny = page.locator('.auth-card button.btn-outline')
  await deny.waitFor()
  const visited: string[] = []
  page.on('request', item => {
    if (item.isNavigationRequest()) visited.push(item.method() + ' ' + item.url())
  })
  return { page, deny, visited }
}

const { state: _state, ...statelessApplication } = application

for (const [name, request] of [['the exact state', application], ['no state', statelessApplication]] as const) {
  test(`"Deny" returns access_denied through the server with ${name}`, browserTest, async t => {
    const { page, deny, visited } = await denyRequest(t, request)
    const [submitted, returned] = await Promise.all([
      page.waitForRequest(origin + '/oauth2/deny'),
      page.waitForRequest(item => item.url().startsWith('https://client.example.test/')),
      deny.click(),
    ])

    const fields = new URLSearchParams(submitted.postData()!)
    assert.ok(fields.get('consent_token'))
    fields.delete('consent_token')
    const { prompt: _prompt, ...expected } = request
    assert.deepEqual(Object.fromEntries(fields), expected)

    const answer = new URL(application.redirect_uri)
    answer.searchParams.set('error', 'access_denied')
    answer.searchParams.set('error_description', 'The user denied the request.')
    if ('state' in request) answer.searchParams.set('state', request.state)
    assert.equal(returned.url(), answer.href)
    assert.deepEqual(visited, ['POST ' + origin + '/oauth2/deny', 'GET ' + answer.href])
  })
}

test('"Deny" does not open an address the server refuses', browserTest, async t => {
  const { page, deny, visited } = await denyRequest(t,
    { ...application, redirect_uri: 'https://unlisted.example.test/callback' })
  await deny.click()
  await page.waitForURL(url => url.pathname !== '/authorize')
  const failure = origin + '/error?code=400&error=invalid_request'
  assert.deepEqual(visited, ['POST ' + origin + '/oauth2/deny', 'GET ' + failure])
  assert.equal(page.url(), failure)
})
