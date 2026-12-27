import { expect, it } from 'vitest'
import { deliver, overs } from '../packages/cricket/demo'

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
