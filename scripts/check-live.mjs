import assert from 'node:assert/strict'
import WebSocket from 'ws'

const origin = new URL(process.env.KRIKBUZZ_TEST_ORIGIN ?? 'http://localhost:5173').origin
const clientsPerRun = Number(process.env.KRIKBUZZ_TEST_CLIENTS ?? 50)
assert.ok(Number.isInteger(clientsPerRun) && clientsPerRun >= 1 && clientsPerRun <= 1000, 'Use 1 to 1000 clients per load generator')
const socketOrigin = origin.replace(/^http/, 'ws')
const snapshot = async () => (await (await fetch(origin + '/api/matches')).json()).matches.find(match=>match.id==='demo').latest
const start = (await snapshot()).seq
function receive(cursor, count) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketOrigin + '/ws?matchId=demo&since=' + cursor)
    const events = []
    const timer = setTimeout(() => { socket.terminate(); reject(Error('Delivery timeout')) }, 12000)
    socket.on('error', reject)
    socket.on('message', bytes => {
      const ball = JSON.parse(bytes.toString())
      if (ball.type !== 'ball') return
      events.push({ seq:ball.seq, type:ball.type, delay:Date.now()-ball.at })
      if (events.length === count) { clearTimeout(timer); socket.close(); resolve(events) }
    })
  })
}
const clients = await Promise.all(Array.from({length:clientsPerRun}, () => receive(start,3)))
for (const events of clients) {
  assert.deepEqual(events.map(e=>e.seq), [start+1,start+2,start+3])
  assert.ok(events.every(e=>e.type==='ball' && e.delay<1000))
}
const replay = await receive(start+1,3)
assert.deepEqual(replay.map(e=>e.seq), [start+2,start+3,start+4])
const history = await (await fetch(origin+'/api/matches/demo/balls?since='+(start+1))).json()
assert.deepEqual(history.balls.slice(0,3).map(e=>e.seq),replay.map(e=>e.seq))
console.log(clientsPerRun, 'clients received 3 consecutive balls each. Maximum delay in ms:',Math.max(...clients.flat().map(e=>e.delay)))
console.log('Reconnect returned two missed balls followed by the next live delivery.')
