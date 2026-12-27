import { expect, it } from 'vitest'
import { deliver, overs } from '../packages/cricket/demo'
import {simulatePlay} from '../packages/cricket/play'

it('stops a chase on the winning completed run but counts boundaries in full', () => {
  const chase = {...deliver(null,1,'0').state, innings:2, target:1}
  const single = deliver(chase,2,'3')
  expect(single).toMatchObject({outcome:'1',batterRuns:1,state:{done:true,runs:1}})
  expect(single.commentary).toContain('That wins it!')
  expect(deliver({...chase,target:2},2,'3').runs).toBe(2)
  expect(deliver(chase,2,'6').runs).toBe(6)
})

it('keeps the replay and commentary on the same shot for both sides of the field', () => {
  const zones = new Set<string>()
  for (let seq=1;seq<=60;seq++) {
    const ball=deliver(null,seq,'4',1000,'coast-cup')
    expect(simulatePlay(ball.matchId,ball.seq,ball.outcome)).toEqual(ball.play)
    expect(ball.commentary).toContain(ball.play.action)
    zones.add(ball.play.zone)
  }
  expect(zones.has('cover') && zones.has('square leg')).toBe(true)
  expect(deliver(null,1,'W').play.zone).toBe('stumps')
})

it('counts extras, free hits and completed overs', () => {
  let ball = deliver(null, 1, 'Nb')
  expect(ball.state).toMatchObject({ freeHit: true, runs: 1, legalBalls: 0 })
  for (const outcome of ['Wd','W','B','Lb','1','0','2'] as const) ball = deliver(ball.state, ball.seq+1, outcome)
  expect(ball.state).toMatchObject({ wickets: 0, runs: 7, legalBalls: 6, freeHit: false })
  expect(overs(ball.state.legalBalls)).toBe('1.0')
})

it('ends an all-out innings, sets the chase target and starts the next match', () => {
  let ball = deliver(null, 1, 'W')
  for (let i=2; i<=10; i++) ball = deliver(ball.state, i, 'W')
  expect(ball.state).toMatchObject({ done: true, wickets: 10 })
  ball = deliver(ball.state, 11, 'Wd')
  expect(ball.state).toMatchObject({ innings: 2, target: 1, done: true, legalBalls: 0 })
  expect(deliver(ball.state, 12, '4').state).toMatchObject({ innings: 1, cycle: 2, runs: 4 })
})
