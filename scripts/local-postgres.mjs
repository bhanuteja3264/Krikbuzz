// Windows development only. No Windows service or changes to the system cluster.
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

const [action] = process.argv.slice(2)
if (process.platform !== 'win32' || !['start', 'stop', 'status', 'copy-password'].includes(action)) {
  console.error('Usage on Windows: node scripts/local-postgres.mjs start|stop|status|copy-password')
  process.exit(1)
}

const bin = join(process.env.ProgramFiles, 'PostgreSQL', '18', 'bin')
const root = join(process.env.LOCALAPPDATA, 'Krikbuzz', 'postgres18')
const data = join(root, 'data')
const adminFile = join(root, 'admin.pw')
const appFile = join(root, 'database.env')
const host = '127.0.0.1'
const port = '5433'
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)))

function run(name, args, options = {}, allowed = [0]) {
  const result = spawnSync(join(bin, name + '.exe'), args, {
    encoding: 'utf8', windowsHide: true, env, ...options,
  })
  if (result.error) throw result.error
  if (!allowed.includes(result.status)) {
    // Never echo SQL input or connection strings on failure.
    const detail = options.input ? '' : result.stderr?.trim() || ''
    throw new Error(`${name} failed (${result.status}). ${detail}`)
  }
  return result
}

function sql(user, password, database, input) {
  return run('psql', ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1',
    '-h', host, '-p', port, '-U', user, '-d', database], {
    env: { ...env, PGPASSWORD: password, PGCONNECT_TIMEOUT: '4' }, input,
  }).stdout.trim()
}

function main() {
  const initialized = existsSync(join(data, 'PG_VERSION'))
  if (!initialized && action !== 'start') throw new Error('Start the Krikbuzz database first.')
  if (!initialized && !existsSync(root)) {
    if (!existsSync(join(bin, 'initdb.exe'))) throw new Error('PostgreSQL 18 is missing.')
    mkdirSync(root, { recursive: true })
    const save = (path, value) => writeFileSync(path, value, { flag: 'wx', mode: 0o600 })
    save(adminFile, randomBytes(32).toString('hex') + '\n')
    const password = randomBytes(32).toString('hex')
    save(appFile, `DATABASE_URL=postgresql://krikbuzz:${password}@${host}:${port}/krikbuzz\n`)
  }
  const config = parseEnv(readFileSync(appFile, 'utf8'))
  const appPassword = new URL(config.DATABASE_URL).password
  if (!/^[a-f0-9]{64}$/.test(appPassword)) throw new Error('Invalid local database configuration.')
  if (action === 'copy-password') {
    const clip = spawnSync(join(process.env.SystemRoot, 'System32', 'clip.exe'), [],
      { input: appPassword, windowsHide: true })
    if (clip.status !== 0) throw new Error('Unable to copy the password.')
    console.log('Local Krikbuzz password copied. Paste it into pgAdmin, then clear the clipboard.')
    return
  }
  if (!initialized) {
    run('initdb', ['-D', data, '-U', 'krikbuzz_admin', '--pwfile=' + adminFile,
      '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C',
      '-c', 'listen_addresses=' + host, '-c', 'port=' + port])
  }
  const running = run('pg_ctl', ['-D', data, 'status'], {}, [0, 3]).status === 0
  if (action === 'stop') {
    if (running) run('pg_ctl', ['-D', data, '-w', 'stop', '-m', 'fast'])
    console.log('Krikbuzz PostgreSQL stopped.')
    return
  }
  if (!running) {
    if (action === 'status') throw new Error('Krikbuzz PostgreSQL is stopped.')
    // PostgreSQL can inherit a pipe and keep the launcher waiting after pg_ctl exits.
    run('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-w', 'start'],
      { stdio: 'ignore' })
  }
  if (action === 'start') {
    const admin = readFileSync(adminFile, 'utf8').trim()
    const query = input => sql('krikbuzz_admin', admin, 'postgres', input)
    if (!query("SELECT 1 FROM pg_roles WHERE rolname = 'krikbuzz'")) {
      query(`CREATE ROLE krikbuzz LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${appPassword}'`)
    }
    if (!query("SELECT 1 FROM pg_database WHERE datname = 'krikbuzz'")) {
      query('CREATE DATABASE krikbuzz OWNER krikbuzz')
    }
  }
  const result = sql('krikbuzz', appPassword, 'krikbuzz',
    'SELECT current_database(), current_user, inet_server_addr(), inet_server_port(), rolsuper FROM pg_roles WHERE rolname=current_user')
  if (result !== `krikbuzz|krikbuzz|${host}|${port}|f`) throw new Error('Unexpected database or role.')
  console.log(`Verified krikbuzz database and non-superuser login on ${host}:${port}.`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
