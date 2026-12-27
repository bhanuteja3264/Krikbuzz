// Version 1 of a fictional fixture. Relative timestamps and outcomes are identical on every process.
export const testId = 'ind-nz-test'
export const playingXI = {
  India: ['Yashasvi Jaiswal','KL Rahul','Devdutt Padikkal','Shubman Gill','Rishabh Pant','Ravindra Jadeja','Nitish Kumar Reddy','Washington Sundar','Jasprit Bumrah','Mohammed Siraj','Prasidh Krishna'],
  'New Zealand': ['Tom Latham','Devon Conway','Will Young','Rachin Ravindra','Daryl Mitchell','Glenn Phillips','Tom Blundell','Nathan Smith','Matt Henry','Kyle Jamieson','Jacob Duffy'],
}
type Side = keyof typeof playingXI
type TestOutcome = '0'|'1'|'2'|'3'|'4'|'6'|'W'|'Nb'|'Wd'
const plan = [
  {side:'New Zealand', overs:94, wickets:10},
  {side:'India', overs:118, wickets:7},
  {side:'New Zealand', overs:90, wickets:10},
  {side:'India', overs:90, wickets:3},
] as const
const hour = 3600000
export function buildTestFixture() {
  let seed=14879
  function random(n:number) { seed=(Math.imul(1664525,seed)+1013904223)>>>0; return Math.floor(seed/4294967296*n) }
  let day=1, totalLegal=0, at=0
  const timeline:TestDelivery[]=[]
  const totals:number[]=[]
  for (const [index, innings] of plan.entries()) {
    const batting=playingXI[innings.side]
    const fielding=innings.side==='India' ? playingXI['New Zealand'] : playingXI.India
    const attack=innings.side==='India' ? [8,9,10,7,3,5] : [8,9,10,5,7,6]
    let runs=0, wickets=0, legal=0, striker=0, nonStriker=1
    const target=index===3 ? totals[0]+totals[2]-totals[1]+1 : null
    const outcomes:TestOutcome[]=['0','0','0','0','0','0','1','1','2','4','0','0','1','0','0','0','0','0','0','0','0','0','1','4','0','0','0','0','0','6']
    while(legal<innings.overs*6) {
      const delay=(20+random(21))*1000
      const preceding=timeline.at(-1)
      let interval=''
      if(preceding?.legal && totalLegal && totalLegal%540===0) {
        interval='Stumps'; at=(day++)*24*hour
      } else if(preceding?.legal && totalLegal && totalLegal%180===0) {
        interval=totalLegal%540===180?'Lunch':'Tea'
        at+=(interval==='Lunch'?40:20)*60000
      } else if(preceding && preceding.innings!==index+1) { interval='Innings break'; at+=600000 }
      if(preceding) {preceding.interval=interval;at+=delay}
      const over=Math.floor(legal/6)+1, ball=legal%6+1
      const bowler=fielding[attack[(over-1)%attack.length]]
      const batter=batting[striker], partner=batting[nonStriker]
      const extra=random(100)
      let outcome:TestOutcome=extra===1?'Wd':extra===2?'Nb':outcomes[random(outcomes.length)]
      if(target!==null && outcome==='2' && runs+1===target) outcome='1'
      const valid=outcome!=='Wd' && outcome!=='Nb'
      const wicketBall=Math.ceil((wickets+1)*innings.overs*6/innings.wickets)
      if(valid && wickets<innings.wickets && legal+1===wicketBall) outcome='W'
      if(valid) {legal++;totalLegal++}
      if(outcome==='W') {wickets++; if(wickets<10) striker=wickets+1}
      else {
        const scored=valid?Number(outcome):1
        runs+=scored
        if(valid && scored%2) [striker,nonStriker]=[nonStriker,striker]
      }
      if(valid && legal%6===0) [striker,nonStriker]=[nonStriker,striker]
      const won=target!==null && runs>=target
      const end=wickets===10 || won || legal===innings.overs*6
      timeline.push({seq:timeline.length+1,at,day,innings:index+1,side:innings.side,over,ball,batter,partner,bowler,striker,nonStriker,outcome,legal:valid,
        legalBalls:legal,runs,wickets,target,interval:'',declared:end && index===1,result:won?'India won by '+(10-wickets)+' wickets':null})
      if(end) break
    }
    totals.push(runs)
  }
  return timeline
}
export type TestDelivery = {
  seq:number,at:number,day:number,innings:number,side:Side,over:number,ball:number,batter:string,partner:string,bowler:string,striker:number,nonStriker:number,
  outcome:TestOutcome,legal:boolean,legalBalls:number,runs:number,wickets:number,target:number|null,interval:string,declared:boolean,result:string|null
}

export function testSnapshot(timeline:TestDelivery[],start:number,now:number) {
  let lo=0,hi=timeline.length
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(start+timeline[mid].at<=now)lo=mid+1;else hi=mid}
  const latest=timeline[lo-1]
  const next=timeline[lo]
  const scorecards=[]
  for(let innings=1; innings<=(latest?.innings??0); innings++) {
    const score=timeline.slice(0,lo).findLast(b=>b.innings===innings)!
    scorecards.push({innings,side:score.side,runs:score.runs,wickets:score.wickets,legalBalls:score.legalBalls,declared:score.declared})
  }
  return {id:testId, source:'scripted-test',start, latest, nextAt:next ? start+next.at : null,
    interval:latest?.interval??'',recent:timeline.slice(Math.max(0,lo-8),lo).reverse(),scorecards}
}
