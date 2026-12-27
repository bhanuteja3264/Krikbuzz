// Public discovery and redirect checks only. Never submit credentials or follow a redirect.
import { parseEnv } from 'node:util'
import { readFile } from 'node:fs/promises'

export async function checkCognito(settings) {
  const config = settings ?? parseEnv(await readFile(new URL('../.env', import.meta.url), 'utf8'))
  const { AWS_REGION: region, COGNITO_USER_POOL_ID: pool, COGNITO_CLIENT_ID: client,
    COGNITO_DOMAIN: domain, COGNITO_REDIRECT_URI: callback } = config
  if (!region || !pool?.startsWith(region + '_') || !client || !domain || !callback) {
    throw new Error('Check the Cognito settings and region in .env.')
  }

  const issuer = `https://cognito-idp.${region}.amazonaws.com/${pool}`
  const options = () => ({ redirect: 'manual', signal: AbortSignal.timeout(10000) })
  const discovery = await fetch(issuer + '/.well-known/openid-configuration', options())
  if (!discovery.ok) throw new Error(`Discovery returned HTTP ${discovery.status}. Check the pool ID.`)
  const metadata = await discovery.json()
  if (metadata.issuer !== issuer || metadata.authorization_endpoint !== domain + '/oauth2/authorize') {
    throw new Error('The configured Cognito domain and user pool do not match discovery.')
  }
  console.log('Pool issuer and login domain match.')

  const local = new URL(callback)
  async function redirect(scope, extra) {
    const url = new URL(metadata.authorization_endpoint)
    url.search = new URLSearchParams({ client_id: client, response_type: 'code',
      redirect_uri: callback, scope, ...extra })
    const response = await fetch(url, options())
    const location = response.headers.get('location')
    if (response.status !== 302 || !location) {
      throw new Error(`Expected a redirect, received HTTP ${response.status}. Check app client settings.`)
    }
    return new URL(location, url)
  }

  async function checkScopes(scope) {
    const target = await redirect(scope, { prompt: 'none' })
    if (target.origin !== local.origin || target.pathname !== local.pathname) {
      throw new Error('Cognito did not redirect to the configured callback. Check the client and return URL.')
    }
    const error = target.searchParams.get('error')
    // With no browser session, login_required means Cognito accepted the request.
    if (error === 'login_required') return true
    if (error === 'invalid_scope') return false
    throw new Error('Unexpected authorization response. Check the authorization code grant and managed login.')
  }

  let scope = 'openid email profile'
  if (!await checkScopes(scope)) {
    if (!await checkScopes('openid email')) {
      throw new Error('Enable openid and email in the Cognito app client first.')
    }
    scope = 'openid email'
    console.error('Callback accepted. Add profile to the app client OpenID Connect scopes.')
    process.exitCode = 1
  } else {
    console.log('Client, callback and openid email profile scopes accepted.')
  }
  const google = await redirect(scope, { identity_provider: 'Google' })
  const googleClientId = google.searchParams.get('client_id')
  if (google.origin !== 'https://accounts.google.com' || !googleClientId ||
      !/^[\w-]+\.apps\.googleusercontent\.com$/.test(googleClientId) ||
      google.searchParams.get('redirect_uri') !== domain + '/oauth2/idpresponse') {
    throw new Error('Google redirect unconfirmed. Check Google under providers and app client login pages.')
  }
  if (config.GOOGLE_LINK_CLIENT_ID && config.GOOGLE_LINK_CLIENT_ID !== googleClientId) {
    throw new Error('GOOGLE_LINK_CLIENT_ID does not match the Google client used by this Cognito pool.')
  }
  console.log('Cognito redirects to the Google web client. No sign-in was attempted.')
  return googleClientId
}

if (import.meta.main) checkCognito().catch(error => {
  console.error(error.message, error.cause?.code ?? '')
  process.exitCode = 1
})
