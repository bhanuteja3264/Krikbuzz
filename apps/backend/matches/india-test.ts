import {simulatePlay,describePlay} from '../../../packages/cricket/play.ts'
import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '../../../packages/database/generated/client.ts'
import { buildTestFixture, testId, testSnapshot } from '../../../packages/cricket/india-test.ts'
import { matches } from '../../../packages/cricket/matches.ts'
import type { Delivery } from '../../../packages/cricket/demo.ts'
import { settleOver } from '../predictions/routes.ts'

const timeline=buildTestFixture()
async function clock(db:PrismaClient) {
  await db.$executeRaw`INSERT INTO fixture_clocks(match_id) VALUES (${testId}) ON CONFLICT DO NOTHING`
  const [row]=await db.$queryRaw<{epoch:bigint}[]>`SELECT floor(extract(epoch FROM started_at)*1000)::bigint AS epoch FROM fixture_clocks WHERE match_id=${testId}`
  return Number(row.epoch)
}

export function registerIndiaTest(app:FastifyInstance,db:PrismaClient) {
  app.get('/api/matches/ind-nz-test',async()=>testSnapshot(timeline,await clock(db),Date.now()))
}

export function testBall(index:number,start:number):Delivery {
  const b=timeline[index],next=timeline[index+1]
  const runs=b.legal?Number(b.outcome==='W'?0:b.outcome):1
  const play=simulatePlay(testId,b.seq,b.outcome)
  const delivery={
    type:'ball' as const,matchId:testId as typeof testId,seq:b.seq,cycle:1,at:start+b.at,nextAt:next?start+next.at:null,
    innings:b.innings,over:b.over,ball:b.ball,batter:b.batter,partner:b.partner,bowler:b.bowler,
    runs,batterRuns:b.legal?runs:0,outcome:b.outcome,legal:b.legal,test:b,
    play,
    state:{cycle:1,innings:b.innings,runs:b.runs,wickets:b.wickets,legalBalls:b.legalBalls,
      striker:b.striker,partner:b.nonStriker,next:b.wickets+2,target:b.target,freeHit:false,done:next?.innings!==b.innings},
  }
  return {...delivery,commentary:describePlay(delivery)}
}

// Import only deliveries that have actually happened on the persistent Test clock.
// A restart may need several sessions of history. Insert them in one statement.
export async function testWriter(db:PrismaClient) {
  const start=await clock(db)
  let due=start
  return async function sync(){
    const now=Date.now()
    if(now<due)return []
    const result=await db.$transaction(async tx=>{
      const [lock]=await tx.$queryRaw<{acquired:boolean}[]>`SELECT pg_try_advisory_xact_lock(${matches[testId].lock}::bigint) AS acquired`
      if(!lock.acquired)return
      const [row]=await tx.$queryRaw<{seq:number}[]>`SELECT seq FROM match_balls WHERE match_id=${testId} ORDER BY seq DESC LIMIT 1`
      let index=row?.seq??0
      const history:Delivery[]=[]
      while(timeline[index] && start+timeline[index].at<=now) history.push(testBall(index++,start))
      if(history.length){
        await tx.$executeRaw`INSERT INTO match_balls(match_id,seq,delivery)
          SELECT ${testId},(b->>'seq')::int,b FROM jsonb_array_elements(${JSON.stringify(history)}::jsonb) b`
        const open=await tx.$queryRaw<{innings:number,over_no:number}[]>`SELECT DISTINCT innings,over_no FROM over_predictions
          WHERE match_id=${testId} AND points IS NULL`
        for(const ball of history){
          if(open.some(p=>p.innings===ball.innings && (p.over_no===ball.over||ball.state.done))) await settleOver(tx,ball)
        }
      }
      return {history,index}
    })
    if(!result)return []
    due=timeline[result.index]?start+timeline[result.index].at:Infinity
    return result.history
  }
}
