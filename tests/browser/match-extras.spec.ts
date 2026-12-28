import { test, expect } from '@playwright/test'
import { deliver } from '../../packages/cricket/demo'

test('delivery marks follow ball outcomes, respect reduced motion and save the score for offline reload', async ({page}) => {
  const first = deliver(null, 40, '0')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.route('**/api/auth/refresh', route=>route.fulfill({status:401,json:{}}))
  await page.route('**/api/matches', route=>route.fulfill({json:{matches:[{id:'demo',recent:[first]}]}}))
  await page.route('**/api/matches/demo/chat', route=>route.fulfill({json:{cycle:1,messages:[]}}))
  let send:(ball:typeof first)=>void=()=>{}
  await page.routeWebSocket('**/ws?**', socket=>{send=ball=>socket.send(JSON.stringify(ball))})
  await page.goto('/matches/demo')
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await expect(page.locator('.match-header')).toContainText('Sign in')
  let ball=first
  for(const [outcome,label] of [['2','+2'],['4','+4'],['W','Wicket']] as const) {
    ball=deliver(ball.state,ball.seq+1,outcome)
    send(ball)
    await expect(page.getByRole('region',{name:'Delivery replay'})).toContainText(ball.play.zone)
    await expect(page.locator('.shot-ball')).toHaveCSS('animation-name','none')
    await expect(page.locator('.delivery-mark')).toContainText(label)
  }
  await expect(page.locator('.bail')).toHaveCSS('animation-name','none')
  await expect.poll(()=>page.evaluate(async()=>{
    const saved=await caches.match('/saved-score')
    return saved ? (await saved.json()).seq : 0
  })).toBe(ball.seq)
  await page.context().setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await expect(page.getByRole('heading',{name:'Offline scorecard'})).toBeVisible()
  await expect(page.locator('#score')).toHaveText('6/1')
})

test('dictation fills an editable question before the fan submits it',async({page})=>{
  const first=deliver(null,1,'1')
  await page.route('**/api/matches',route=>route.fulfill({json:{matches:[{id:'demo',recent:[first]}]}}))
  await page.routeWebSocket('**/ws?**',()=>{})
  await page.addInitScript(()=>{
    Object.defineProperty(window,'SpeechRecognition',{value:class {
      onresult?: (event:unknown)=>void
      onend?:()=>void
      start(){this.onresult?.({results:[[{transcript:'Who is the top scorer?'}]]});this.onend?.()}
      abort(){}
    }})
  })
  await page.goto('/matches/demo')
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await page.getByRole('button',{name:'Dictate question'}).click()
  await expect(page.getByLabel('Your question')).toHaveValue('Who is the top scorer?')
})

test('launch and reload show a short static intro when reduced motion is requested',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/')
  const cheer=page.locator('.crowd-welcome')
  await expect(cheer).toBeVisible()
  await expect(cheer).toHaveAttribute('aria-hidden','true')
  await expect(cheer).toHaveCSS('animation-name','none')
  await page.reload()
  await expect(cheer).toBeVisible()
  expect(await cheer.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
  await expect(cheer).toHaveCount(0)
})

test('returning to the installed app replays the intro after a longer absence',async({page})=>{
  await page.clock.install()
  await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}))
  await page.goto('/matches')
  const skip=page.getByRole('button',{name:'Skip intro'})
  await skip.click()
  const hidden=(value:boolean)=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
    document.dispatchEvent(new Event('visibilitychange'))
  },value)
  await hidden(true)
  await page.clock.fastForward(2000)
  await hidden(false)
  await expect(skip).toHaveCount(0)
  await hidden(true)
  await page.clock.fastForward(15000)
  await hidden(false)
  await expect(skip).toBeVisible()
  await page.clock.fastForward(3400)
  await expect(skip).toHaveCount(0)
})

test('adds and renders a selectable cricket sticker in moderated chat',async({page})=>{
  const first=deliver(null,50,'0')
  await page.route('**/api/auth/refresh',route=>route.fulfill({json:{token:'fan-token'}}))
  await page.route('**/api/matches',route=>route.fulfill({json:{matches:[{id:'demo',recent:[first]}]}}))
  await page.route('**/api/matches/demo/chat',async route=>{
    if(route.request().method()==='GET') return route.fulfill({json:{cycle:first.cycle,messages:[]}})
    const text=(route.request().postDataJSON() as {text:string}).text
    return route.fulfill({status:201,json:{message:{
      type:'chat',id:'chat-sticker',matchId:'demo',cycle:first.cycle,publicName:'Fan 101',text,createdAt:new Date().toISOString(),
    }}})
  })
  await page.route('**/api/matches/demo/leaderboard',route=>route.fulfill({json:{leaderboard:[]}}))
  await page.route('**/api/matches/demo/predictions',route=>route.fulfill({json:{prediction:{ok:true}}}))
  await page.routeWebSocket('**/ws?**',()=>{})

  await page.goto('/matches/demo')
  await expect(page.getByRole('region',{name:'Fan chat'})).toBeVisible()
  for(const name of ['Six','Four','Wicket','No-ball','Wide'])
    await expect(page.getByRole('button',{name:`Attach ${name} sticker`})).toBeVisible()
  await expect(page.locator('.match-header')).toContainText('My account')
  await page.getByRole('button',{name:'Attach Wide sticker'}).click()
  await page.getByRole('button',{name:'Remove Wide sticker'}).click()
  await expect(page.locator('.sticker-draft')).toHaveCount(0)
  for(const name of ['Six','Four','Wicket','No-ball','Wide'])
    await page.getByRole('button',{name:`Attach ${name} sticker`}).click()
  await expect(page.getByLabel('Message')).toHaveValue('')
  await expect(page.locator('.sticker-draft .chat-sticker')).toHaveCount(5)
  await page.getByRole('button',{name:'Send'}).click()
  await expect(page.locator('.sticker-draft')).toHaveCount(0)
  await expect(page.locator('.chat-messages .chat-sticker b')).toHaveText(['6','4','W','Nb','Wd'])
  const artwork = (selector:string) => page.locator(selector).evaluateAll(els=>els.map(el=>{
    const style=getComputedStyle(el)
    return [el.innerHTML,style.color,style.getPropertyValue('--cut'),style.getPropertyValue('--top')]
  }))
  await expect(artwork('.chat-messages .sticker-art')).resolves.toEqual(await artwork('.sticker-tray .sticker-art'))
})
