import { oversLimit, type Delivery } from './demo.ts'

export const buckets = ['0-5', '6-10', '11+'] as const
export type Bucket = typeof buckets[number]
export function pointsFor(bucket: Bucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2
  return [10,3,0][Math.abs(buckets.indexOf(bucket)-actual)]
}
export function nextOver(ball?: Delivery) {
  if (!ball) return {cycle:1, innings:1, over:1}
  if (ball.matchId==='ind-nz-test') {
    if(!ball.state.done)return {cycle:ball.cycle,innings:ball.innings,over:ball.over+1}
    return {cycle:ball.cycle,innings:ball.innings+1,over:1}
  }
  if (!ball.state.done && ball.over < oversLimit)
    return {cycle:ball.cycle, innings:ball.innings, over:ball.over+1}
  return ball.innings === 1 ? {cycle:ball.cycle, innings:2, over:1} :
    {cycle:ball.cycle+1, innings:1, over:1}
}
