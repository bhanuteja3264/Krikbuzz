// Local development only. Production uses an attached workload role.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { checkCognito } from './check-cognito.mjs'

const profile = 'krikbuzz-dev'

function aws(...args) {
  const local = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Amazon', 'AWSCLIV2', 'aws.exe')
  const command = process.platform === 'win32' && existsSync(local) ? local : 'aws'
  return execFileSync(command, [...args, '--profile', profile, '--no-cli-pager'], {
    encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export function checkLocalIdentity(read = aws) {
  // AWS Projects uses a separate source login. The API must only use
  // the pool-scoped role, never the project administrator profile.
  let role
  try { role = read('configure', 'get', 'role_arn') }
  catch (error) {
    if (error.status !== 1) throw error // 'configure get' returns 1 for a missing key.
  }
  if (role) {
    const match = /^arn:aws:iam::(\d{12}):role\/KrikbuzzLinkingDev$/.exec(role)
    if (!match || read('configure', 'get', 'source_profile') !== 'krikbuzz-project') {
      throw new Error('Expected the KrikbuzzLinkingDev role with the krikbuzz-project source profile.')
    }
    const caller = read('sts', 'get-caller-identity', '--query', 'Arn', '--output', 'text')
    if (!caller.startsWith('arn:aws:sts::' + match[1] + ':assumed-role/KrikbuzzLinkingDev/')) {
      throw new Error('The active AWS role does not match the development role.')
    }
    return
  }
  const login = read('configure', 'get', 'login_session')
  if (!/^arn:aws:iam::\d{12}:user\/(?:[^/]+\/)*krikbuzz-dev$/.test(login)) {
    throw new Error('Use the dedicated krikbuzz-dev IAM user.')
  }
  const caller = read('sts', 'get-caller-identity', '--query', 'Arn', '--output', 'text')
  if (caller !== login) throw new Error('AWS profile and active identity differ.')
}

async function main() {
  if (existsSync('.env')) process.loadEnvFile('.env')
  if (process.env.NODE_ENV === 'production' || process.env.AWS_ACCESS_KEY_ID || process.env.AWS_SECRET_ACCESS_KEY ||
      process.env.AWS_SESSION_TOKEN || process.env.AWS_WEB_IDENTITY_TOKEN_FILE) {
    throw new Error('Use a development shell with AWS browser sign-in and no credential overrides.')
  }
  process.env.AWS_PROFILE = profile
  try { checkLocalIdentity() }
  catch {
    throw new Error('The krikbuzz-dev AWS profile is missing, invalid or expired. For AWS Projects, sign in with aws login --profile krikbuzz-project --region ap-south-1 and configure the scoped role in docs/AUTH_SETUP.md.')
  }
  process.env.GOOGLE_LINK_CLIENT_ID = await checkCognito(process.env)
  if (process.exitCode) return
  await import('../apps/backend/server.ts')
}

if (import.meta.main) main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
