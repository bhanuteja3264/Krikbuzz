import { connectDatabase } from '../../packages/database/client.ts'
import { createApp } from './app.ts'
import { accounts } from './accounts.ts'
import { cognito } from './cognito.ts'
import { settings } from './config.ts'
import { registerMatches } from './matches/routes.ts'
import { registerIndiaTest } from './matches/india-test.ts'
import { registerExtras } from './matches/extras.ts'
import { registerPredictions } from './predictions/routes.ts'
import { chatModeration } from './chat/moderation.ts'
import { registerChat } from './chat/routes.ts'
import { bedrockCommentary } from './matches/commentary.ts'
import { bedrockAsk, registerAsk } from './matches/ask.ts'

const config = settings.parse(process.env)
const database = connectDatabase()
const auth = cognito(config)
const users = accounts(database)
const app = createApp(config, auth, users)
registerIndiaTest(app,database)
registerPredictions(app,database,auth,users)
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void app.close() })
await database.$connect()
await database.user.count()
const onDelivery = registerExtras(app,database,config,auth,users)
const publishChat = await registerMatches(app,database,bedrockCommentary(config,database),auth,users,onDelivery,config.REDIS_URL)
registerChat(app,database,auth,users,chatModeration(config,database),publishChat)
registerAsk(app,database,bedrockAsk(config,database))
app.addHook('onClose', async () => { await database.$disconnect() })
await app.listen({ port: config.PORT, host: config.HOST ?? '127.0.0.1' })
console.log('Krikbuzz API ready at http://localhost:' + config.PORT)
