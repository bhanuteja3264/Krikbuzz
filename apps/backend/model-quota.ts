import {BedrockRuntimeClient} from '@aws-sdk/client-bedrock-runtime'
import type {Settings} from './config.ts'
import type {PrismaClient} from '../../packages/database/generated/client.ts'

export function modelClient(config:Settings,db?:PrismaClient,kind:'background'|'ask'|'chat'='background') {
  const client=new BedrockRuntimeClient({region:config.AWS_REGION,maxAttempts:1})
  const cap=config.AI_DAILY_CALL_LIMIT
  if(cap!==undefined){
    // Protect interactive features from the always-running simulation.
    const ceiling=kind==='chat'?cap:Math.floor(cap*(kind==='ask'?.7:.4))
    client.middlewareStack.add(next=>async args=>{
      if(!db || ceiling===0)throw Error('AI call budget unavailable')
      const reserved=await db.$executeRaw`INSERT INTO ai_daily_usage(day,calls)
        VALUES ((now() AT TIME ZONE 'UTC')::date,1)
        ON CONFLICT(day) DO UPDATE SET calls=ai_daily_usage.calls+1 WHERE ai_daily_usage.calls<${ceiling}`
      if(reserved!==1)throw Error('Daily AI call limit reached')
      return next(args)
    },{step:'initialize',name:'reserveModelCall'})
  }
  return client
}
