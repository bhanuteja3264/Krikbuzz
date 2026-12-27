import type {Outcome} from './demo.ts'
import type {MatchId} from './matches.ts'

// Generate cricket action alongside the outcome. A commentator can change
// emphasis, but cannot change the shot, the fielding or the result.
const actions = {
  '0': [
    ['Back of a length on off', 'gets right behind it and drops it at his feet', 'pitch'],
    ['Full and straight', 'pushes firmly to mid-on', 'mid-on'],
    ['Width outside off', 'cuts hard but picks out point', 'point'],
    ['On middle and leg', 'turns it straight to square leg', 'square leg'],
    ['A little shorter', 'rocks back and punches to cover', 'cover'],
    ['Just outside off', 'opens the face and steers it straight to backward point', 'backward point'],
    ['Right up in the blockhole', 'digs it out, back down the pitch', 'straight'],
    ['Angling in on off', 'defends with bat and pad close together', 'pitch'],
  ],
  '1': [
    ['On the pads', 'clips it to deep square leg', 'square leg'],
    ['A touch short', 'rides the bounce and guides it down to third', 'third'],
    ['Pitched up on off', 'drives past the bowler to long-off', 'long-off'],
    ['On a length', 'drops it in front of cover and calls straight away', 'cover'],
    ['Too straight', 'works it behind square', 'square leg'],
  ],
  '2': [
    ['Short and wide', 'cuts it behind point, well away from the sweeper', 'backward point'],
    ['On the pads', 'whips it into the gap at deep midwicket', 'midwicket'],
    ['Full outside off', 'leans into the drive and splits the covers', 'cover'],
    ['Back of a length', 'pulls it in front of square', 'square leg'],
  ],
  '3': [
    ['Full outside off', 'drives through extra cover, the chase ends just inside the rope', 'extra cover'],
    ['On middle', 'flicks it through midwicket, a sliding stop saves the boundary', 'midwicket'],
  ],
  '4': [
    ['Overpitched', 'leans forward and threads the drive through the covers', 'cover'],
    ['Short and wide', 'cuts it past backward point and away to the rope', 'backward point'],
    ['Straying down leg', 'glances it fine, well beyond the keeper', 'fine leg'],
    ['A half-volley on middle', 'drives straight back past the bowler', 'straight'],
    ['Short of a length', 'pulls it hard and flat through square leg', 'square leg'],
    ['Full on the pads', 'times the flick through midwicket beautifully', 'midwicket'],
  ],
  '6': [
    ['In the slot', 'plants the front foot and launches it over long-on', 'long-on'],
    ['Short on middle', 'swivels and hooks it over the fine-leg rope', 'fine leg'],
    ['Full outside off', 'gets underneath it and clears the extra-cover boundary', 'extra cover'],
    ['A length ball on leg', 'picks it up and sends it into the stands at midwicket', 'midwicket'],
  ],
  W: [
    ['Full and straight', 'plays across the line and loses middle stump', 'stumps'],
    ['Angling back in', 'leaves a gap between bat and pad, off stump goes flying', 'stumps'],
    ['Right in the blockhole', 'is late bringing the bat down and the bails are off', 'stumps'],
  ],
  Wd: [['Too far outside off', 'leaves it alone', 'outside off'],['Drifting down leg', 'cannot reach it', 'down leg']],
  Nb: [['The front foot is over the line', 'blocks it back down the pitch', 'straight'],['An overstep', 'pushes it to cover', 'cover']],
  B: [['Down the leg side', 'misses it and the keeper can only get a glove on it', 'fine leg']],
  Lb: [['On the pads', 'misses the flick and the ball rolls off the pad towards square leg', 'square leg']],
} satisfies Record<Outcome,string[][]>

export function simulatePlay(matchId:MatchId,seq:number,outcome:Outcome) {
  const choices=actions[outcome]
  // Stable for a replay or a reconstructed Test. Independent of the score RNG.
  let seed=seq+matchId.length*4099
  seed=Math.imul(seed^(seed>>>16),0x45d9f3b)
  seed=Math.imul(seed^(seed>>>16),0x45d9f3b)
  const [line,action,zone]=choices[((seed^(seed>>>16))>>>0)%choices.length]
  return {line,action,zone}
}
type PlayBall={
  matchId:MatchId, seq:number, batter:string, bowler:string, outcome:Outcome,
  play:ReturnType<typeof simulatePlay>, freeHitDelivery?:boolean,
  state:{done:boolean,target:number|null,runs:number,freeHit:boolean}
}

export function describePlay(ball:PlayBall,focus:'batter'|'bowler'='bowler') {
  const {batter,bowler,play,outcome,state}=ball
  const calls:Record<Outcome,string>={
    '0':'No run','1':'A single','2':'Back for two','3':'Three runs','4':'FOUR!',
    '6':'SIX!','W':'OUT! Bowled!','Wd':'Wide','Nb':'No-ball','B':'One bye','Lb':'One leg bye',
  }
  const call=calls[outcome]
  const prefix=focus==='bowler'?bowler+' to '+batter+', '+call:batter+' facing '+bowler+' — '+call
  const finish=state.target!==null&&state.runs>=state.target?' That wins it!':
    state.freeHit&&!state.done?' Free hit to come.':''
  const free=ball.freeHitDelivery?'Free hit. ':''
  return free+prefix+(call.endsWith('!')?' ':'. ')+play.line+', '+batter+' '+play.action+'.'+finish
}
