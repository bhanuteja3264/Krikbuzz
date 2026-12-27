import {describe,it,expect} from 'vitest'
import {buildTestFixture,playingXI,testSnapshot} from '../packages/cricket/india-test.ts'
import {testBall} from '../apps/backend/matches/india-test.ts'
import {nextOver} from '../packages/cricket/predictions.ts'

describe('fictional India v New Zealand Test',()=>{
  const timeline=buildTestFixture()
  it('uses delivery runs for scoring and opens predictions across all innings',()=>{
    const epoch=500000
    for(const [i,delivery] of timeline.entries()){
      const ball=testBall(i,epoch)
      const prior=timeline[i-1]
      expect(ball.runs).toBe(delivery.runs-(prior?.innings===delivery.innings?prior.runs:0))
      expect(ball.batterRuns).toBe(delivery.legal?ball.runs:0)
      const next=timeline[i+1]
      if(!next)expect(ball.nextAt).toBeNull()
      else {
        expect(ball.nextAt).toBe(epoch+next.at)
        if(next.innings!==delivery.innings||next.over!==delivery.over){
          expect(nextOver(ball)).toEqual({cycle:1,innings:next.innings,over:next.over})
        }
      }
    }
  })
  it('selects eleven per side and resolves the actual fourth-innings target',()=>{
    for(const side of Object.values(playingXI)) expect(new Set(side).size).toBe(11)
    expect(playingXI.India).toContain('Mohammed Siraj')
    expect(playingXI.India).toContain('Ravindra Jadeja')
    const ends=timeline.filter((b,i)=>timeline[i+1]?.innings!==b.innings)
    expect(ends.map(b=>b.wickets)).toEqual([10,7,10,2])
    expect(ends[1].declared).toBe(true)
    expect(ends[3].target).toBe(ends[0].runs+ends[2].runs-ends[1].runs+1)
    expect(ends[3].runs).toBeGreaterThanOrEqual(ends[3].target!)
    expect(ends[3].result).toBe('India won by 8 wickets')
  })
  it('has 90 legal overs per completed day and a 20–40 second cadence between breaks',()=>{
    const counts=new Map<number,number>()
    for(const [i,b] of timeline.entries()){
      counts.set(b.day,(counts.get(b.day)??0)+Number(b.legal))
      const prev=timeline[i-1]
      if(prev && !prev.interval){
        expect(b.at-prev.at).toBeGreaterThanOrEqual(20000)
        expect(b.at-prev.at).toBeLessThanOrEqual(40000)
      }
      if(prev && prev.innings===b.innings){
        expect(b.legalBalls-prev.legalBalls).toBe(Number(b.legal))
        if(b.over!==prev.over) expect(b.bowler).not.toBe(prev.bowler)
      }
    }
    expect([...counts.values()].slice(0,-1)).toEqual([540,540,540,540])
  })
  it('returns the same delivery to a returning fan without revealing future balls',()=>{
    const start=1700000000000
    const ball=timeline[198]
    const state=testSnapshot(timeline,start,start+ball.at)
    expect(state.latest?.seq).toBe(199)
    expect(state.recent.every(b=>b.seq<=199)).toBe(true)
    expect(state.nextAt).toBe(start+timeline[199].at)
    expect(testSnapshot(timeline,start,start+timeline.at(-1)!.at).nextAt).toBeNull()
  })
})
