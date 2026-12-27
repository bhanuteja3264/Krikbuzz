import {simulatePlay,describePlay} from './play.ts'
import type { MatchId } from './matches.ts'
import type { TestDelivery } from './india-test.ts'
export const teams = ['Mumbai Harbour', 'Chennai Coast']
export const squads = [
  ['A. Kale', 'R. Patel', 'S. Bhat', 'K. Roy', 'D. Mehta', 'N. Shah', 'V. Rao', 'P. More', 'J. Sethi', 'T. Gill', 'M. Das'],
  ['V. Anand', 'S. Mani', 'A. Ravi', 'R. Dev', 'K. Bala', 'N. Sen', 'D. Kumar', 'H. Nair', 'P. Lal', 'J. Prem', 'T. Iyer'],
]
export const fiveSquads = [
  ['S. Kumar','D. Bhat','R. Rao','N. Desai','A. Jain','S. Prasad','K. Iyer','M. Singh','C. Raj','D. Kapoor','L. Das'],
  ['P. Raju','V. Goud','H. Khan','S. Menon','K. Verma','A. Nair','T. Yadav','R. Bose','Z. Ali','M. Naidu','S. Sen'],
]
export const oversLimit = 5
export type Outcome = '0'|'1'|'2'|'3'|'4'|'6'|'W'|'Wd'|'Nb'|'B'|'Lb'
const outcomes: Outcome[] = ['0','0','0','1','1','1','2','3','4','4','6','W','Wd','Nb','B','Lb']
export type State = {
  cycle: number, innings: number, runs: number, wickets: number, legalBalls: number,
  striker: number, partner: number, next: number, target: number|null, freeHit: boolean, done: boolean
}
const start: State = {cycle:1,innings:1,runs:0,wickets:0,legalBalls:0,striker:0,partner:1,next:2,target:null,freeHit:false,done:false}
export const overs = (n:number) => Math.floor(n/6) + '.' + n%6
export function players(s:State, matchId:MatchId='demo') {
  const lineup=matchId==='five-over' ? fiveSquads : squads
  const batting = lineup[s.innings-1]
  return { batter:batting[s.striker], partner:batting[s.partner], bowler:lineup[2-s.innings][6+Math.floor(s.legalBalls/6)%5] }
}
export function deliver(previous:State|null, seq:number, outcome = outcomes[Math.floor(Math.random()*outcomes.length)], now = Date.now(),matchId:MatchId = 'demo') {
  let s = {...(previous ?? start)}
  if (s.done) s = s.innings===1 ? {...start, innings:2, cycle:s.cycle,target:s.runs+1} : {...start,cycle:s.cycle+1}
  const before = players(s,matchId)
  const over = Math.floor(s.legalBalls/6)+1
  const ball = s.legalBalls%6+1
  if (s.freeHit && outcome==='W') outcome='0'
  // A chase ends on the winning completed run. Boundaries still count in full.
  if (s.target!==null && (outcome==='2'||outcome==='3') && Number(outcome)>s.target-s.runs) {
    outcome=s.target-s.runs===1?'1':'2'
  }
  const freeHitDelivery=s.freeHit
  const legal = outcome!=='Wd' && outcome!=='Nb'
  const extra = ['Wd','Nb','B','Lb'].includes(outcome)
  const runs = extra ? 1 : outcome==='W' ? 0 : Number(outcome)
  s.runs+=runs
  if (outcome==='W') {
    s.wickets++
    if (s.wickets<10) s.striker=s.next++
  }
  if (legal && runs%2) [s.striker,s.partner]=[s.partner,s.striker]
  if (legal && ++s.legalBalls%6===0) [s.striker,s.partner]=[s.partner,s.striker]
  if (legal) s.freeHit=false
  if (outcome==='Nb') s.freeHit=true
  s.done=s.legalBalls>=oversLimit*6 || s.wickets===10 || (s.target!==null && s.runs>=s.target)
  const play=simulatePlay(matchId,seq,outcome)
  const delivery={type:'ball' as const,matchId,seq,at:now,cycle:s.cycle,innings:s.innings,over,ball,outcome,legal,runs,batterRuns:extra?0:runs,...before,
    state:s,play,freeHitDelivery}
  return {...delivery,commentary:describePlay(delivery)}
}
export type Delivery = Omit<ReturnType<typeof deliver>,'play'|'freeHitDelivery'> & {
  play?:ReturnType<typeof simulatePlay>
  freeHitDelivery?:boolean
  nextAt?:number|null
  test?:TestDelivery
}
