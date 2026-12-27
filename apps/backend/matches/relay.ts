import {createClient} from 'redis'
import {randomUUID} from 'node:crypto'
import type {FastifyInstance} from 'fastify'
import type {Delivery} from '../../../packages/cricket/demo.ts'
import type {ChatEvent, CommentaryEvent, matchHub} from './hub.ts'

type Hub=ReturnType<typeof matchHub>
type Event=ChatEvent|CommentaryEvent
export async function distributedHub(app:FastifyInstance,hub:Hub,store:{
  recent():Promise<Delivery[]>,since(seq:number,limit:number):Promise<Delivery[]>
},url:string,matchId:string="demo"){
  const sender=randomUUID()
  const channel='krikbuzz:'+matchId+':events:v1'
  const pub=createClient({url,disableOfflineQueue:true})
  const sub=pub.duplicate()
  for(const client of [pub,sub]) client.on('error',()=>console.warn('Match relay connection unavailable'))
  let last=(await store.recent())[0]?.seq??0
  let running:Promise<void>|undefined
  let requested=false
  let closed=false
  function catchUp(){
    requested=true
    if(running||closed)return
    running=(async()=>{
      while(requested && !closed){
        requested=false
        const rows=await store.since(last,256)
        for(const b of rows){hub.publishBall(b);last=b.seq}
        if(rows.length===256)requested=true
      }
    })().catch(()=>console.warn('Match relay replay pending')).finally(()=>{running=undefined})
  }
  function forward(event:Event|'ball'){
    if(pub.isReady)void pub.publish(channel,JSON.stringify({sender,event})).catch(()=>console.warn('Match relay publish failed'))
  }
  const tick=setInterval(catchUp,1000)
  tick.unref()
  void pub.connect().catch(()=>{})
  void sub.connect().then(()=>sub.subscribe(channel,msg=>{
    try {
      const packet=JSON.parse(msg)
      if(packet.sender===sender)return
      if(packet.event==='ball')catchUp()
      else if(packet.event?.matchId===matchId && packet.event.type==='chat')hub.publishChat(packet.event)
      else if(packet.event?.matchId===matchId && packet.event.type==='commentary')hub.publishCommentary(packet.event)
    }catch{console.warn('Invalid relay event')}
  })).catch(()=>{})
  app.addHook('onClose',async()=>{
    closed=true;clearInterval(tick)
    for(const client of [pub,sub])if(client.isOpen)client.destroy()
    await running
  })
  return {
    publishBall(_ball:Delivery){catchUp();forward('ball')},
    publishChat(e:ChatEvent){hub.publishChat(e);forward(e)},
    publishCommentary(e:CommentaryEvent){hub.publishCommentary(e);forward(e)},
  }
}
