import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/client.ts'
import { databaseUrl } from './config.ts'

export function connectDatabase(connectionString = databaseUrl()) {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 5000, max: 10 }),
  })
}
