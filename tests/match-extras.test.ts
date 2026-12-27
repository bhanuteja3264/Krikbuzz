import {expect,it,vi} from 'vitest'
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { deliver } from '../packages/cricket/demo.ts'
import { recapWriter } from '../apps/backend/matches/recap.ts'
import { registerExtras } from '../apps/backend/matches/extras.ts'
import { createApp } from '../apps/backend/app.ts'
import { provider,config } from './fixtures.ts'
import type { PrismaClient } from '../packages/database/generated/client.ts'

const sendPush = vi.hoisted(()=>vi.fn(async()=>({})))
vi.mock('web-push',async importOriginal=>({...await importOriginal<typeof import('web-push')>(),sendNotification:sendPush}))

it('uses a model ranking only for selecting grounded innings highlights',async()=>{
  const ball=deliver(null,1,'4')
  const save=vi.fn(async()=>1)
  const db={ $queryRaw:async()=>[{delivery:ball}], $executeRaw:save } as unknown as PrismaClient
  const writer=recapWriter(db,{...config,BEDROCK_COMMENTARY_MODEL_ID:'test'})
  const model=vi.spyOn(BedrockRuntimeClient.prototype,'send')
  try {
    for(const [reply,source] of [['[3,1,0]','ai'],['[999,1,0]','scorecard']]) {
      model.mockResolvedValue({output:{message:{content:[{text:reply}]}}} as never)
      await writer.write(ball)
      const saved=JSON.parse((save.mock.lastCall as unknown as [unknown,string,number,string])[3])
      expect(saved.source).toBe(source)
      expect(saved.highlights).toHaveLength(3)
      expect(saved.highlights).not.toContain('999')
      expect(saved.title).toContain('4/0')
    }
  } finally {writer.close();model.mockRestore()}
})

it('queues a notification for a wicket and leaves routine deliveries silent',async()=>{
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:'test',p256dh:'test'}}
  const db={ $queryRaw:async()=>[{subscription:sub}] } as unknown as PrismaClient
  const app=createApp(config,provider(),{} as never)
  const publish=registerExtras(app,db,{...config,VAPID_PUBLIC_KEY:'test',VAPID_PRIVATE_KEY:'test',VAPID_SUBJECT:'mailto:dev@example.test'},provider(),{} as never)
  const four=deliver(null,1,'4')
  publish(four)
  publish(deliver(four.state,2,'W'))
  await app.close()
  expect(sendPush).toHaveBeenCalledTimes(1)
  expect(sendPush).toHaveBeenCalledWith(sub,expect.stringContaining('Wicket · 4/1'),expect.objectContaining({TTL:60}))
})
