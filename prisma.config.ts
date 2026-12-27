import { defineConfig } from 'prisma/config'
import { databaseUrl } from './packages/database/config.ts'

export default defineConfig({
  schema: 'packages/database/schema.prisma',
  migrations: { path: 'packages/database/migrations' },
  datasource: { url: databaseUrl() },
})
