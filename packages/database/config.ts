import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

// Only the server and Prisma CLI import this file. Never copy secrets into Vite.
if (existsSync('.env')) process.loadEnvFile('.env')

export function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const local = process.env.LOCALAPPDATA
  if (local && process.env.NODE_ENV !== 'production') {
    const path = join(local, 'Krikbuzz', 'postgres18', 'database.env')
    if (existsSync(path)) {
      const { DATABASE_URL } = parseEnv(readFileSync(path, 'utf8'))
      if (!DATABASE_URL) throw new Error('Local database connection is missing.')
      const url = new URL(DATABASE_URL)
      if (url.protocol === 'postgresql:' && url.host === '127.0.0.1:5433'
          && url.pathname === '/krikbuzz' && url.username === 'krikbuzz' && !url.search) return DATABASE_URL
    }
  }
  throw new Error('Set DATABASE_URL or start the local Krikbuzz database first.')
}
