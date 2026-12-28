import { expect, test } from '@playwright/test'
import {testBall} from '../../apps/backend/matches/india-test'
import {deliver} from '../../packages/cricket/demo'

test('shows a bowling loader before the Test snapshot and both selected XIs afterward',async({page})=>{
  const snapshot={matches:[{id:'ind-nz-test',recent:[testBall(0,Date.now())]}]}
  await page.routeWebSocket('**/ws?**',()=>{})
  let releaseSnapshot!:()=>void
  const snapshotReady=new Promise<void>(resolve=>{releaseSnapshot=resolve})
  await page.route('**/api/matches',async route=>{
    await snapshotReady
    await route.fulfill({json:snapshot})
  })

  await page.goto('/matches/ind-nz-test')
  await expect(page.locator('.bowling-loader')).toBeVisible()
  await expect(page.locator('.loader-track')).toBeVisible()
  await expect(page.locator('.match-backdrop')).toHaveCSS('background-image',/linear-gradient/)
  const scene=page.locator('.bowling-loader .bowling-lane')
  const pose=async (fraction:number)=>scene.evaluate((el,at)=>{
    for(const animation of el.getAnimations({subtree:true})){
      animation.pause()
      animation.currentTime=Number(animation.effect!.getTiming().duration)*at
    }
    const part=(name:string)=>el.querySelector('[data-part="'+name+'"]')!
    const position=(name:string)=>new DOMMatrix(getComputedStyle(part(name)).transform)
    return {
      ballX:position('flight').e,ballY:position('flight').f,
      bailY:position('bail6').f,hand:getComputedStyle(part('grip')).opacity,
    }
  },fraction)
  expect((await pose(.38)).hand).toBe('1')
  const release=await pose(.44)
  const bounce=await pose(.65)
  const impact=await pose(.77)
  expect(release.hand).toBe('0')
  expect(bounce.ballX).toBeGreaterThan(release.ballX)
  expect(bounce.ballY).toBeGreaterThan(impact.ballY)
  expect(impact.ballX).toBeGreaterThan(bounce.ballX)
  expect(impact.bailY).toBeCloseTo(0)
  expect((await pose(.88)).bailY).toBeLessThan(-30)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect.poll(()=>scene.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0)
  releaseSnapshot()
  await expect(page.getByRole('heading',{name:'India v New Zealand'})).toBeVisible()
  await expect(page.locator('a[href^="https://"]')).toHaveCount(0)
  await page.getByText('Playing XIs').click()
  await expect(page.locator('.test-lineups ol').nth(0).locator('li')).toHaveCount(11)
  await expect(page.locator('.test-lineups ol').nth(0)).toContainText('Mohammed Siraj')
  await expect(page.locator('.test-lineups ol').nth(0)).toContainText('Ravindra Jadeja')
  await expect(page.locator('.test-lineups ol').nth(1).locator('li')).toHaveCount(11)
  await expect(page.locator('.test-hero')).toContainText('Day 1')
  await expect(page.locator('.test-hero')).toContainText('SIMULATED TEST · FIVE DAYS SCHEDULED')
})

test('the old cookie cannot suppress the centred mobile intro or block live scores',async({page,context})=>{
  await context.addCookies([{url:'http://localhost:5173',name:'kb-cheer',value:'seen'}])
  await page.setViewportSize({width:320,height:800})
  const first={...testBall(0,Date.now()),outcome:'0'}
  await page.route('**/api/matches',r=>r.fulfill({json:{matches:[{id:'ind-nz-test',recent:[first]}]}}))
  let send:()=>void=()=>{}
  await page.routeWebSocket('**/ws?**',socket=>{
    send=()=>socket.send(JSON.stringify({...testBall(1,Date.now()),outcome:'6',at:Date.now()}))
  })
  await page.goto('/matches/ind-nz-test')
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await expect(page.locator('.delivery-mark')).toHaveText('Dot')
  const skip=page.getByRole('button',{name:'Skip intro'})
  await expect(skip).toBeVisible()
  for(const [width,height] of [[320,800],[844,390]]){
    await page.setViewportSize({width,height})
    await expect(skip).toHaveCSS('height',height+'px')
    const scene=(await page.locator('.bowling-lane').boundingBox())!
    expect(scene.width).toBeCloseTo(Math.min(width,740,1.26*height),0)
    expect(scene.x+scene.width/2).toBeCloseTo(width/2,0)
    expect(scene.y+scene.height/2).toBeCloseTo(height/2,0)
    await expect(page.locator('.intro-title')).toBeInViewport({ratio:1})
    await expect(page.locator('.intro-footer')).toBeInViewport({ratio:1})
  }
  await page.setViewportSize({width:320,height:800})
  await skip.click()
  await expect(page.locator('.crowd-welcome')).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Replay intro'})).toHaveCount(0)
  await expect(page.locator('.connection-live')).toHaveCSS('clip-path','inset(50%)')
  await expect(page.getByRole('button',{name:'Replay ball'})).toBeVisible()
  send()
  await expect(page.locator('.delivery-mark.moving')).toHaveText('+6')
  await expect(page.locator('.willow')).toHaveCSS('animation-name','bat-swing')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
  await page.keyboard.press('Escape')
  await expect(page.locator('.crowd-welcome')).toHaveCount(0)
})

test('the fixture list and scorecard show the same restart in IST across time zones',async({browser})=>{
  const page=await browser.newPage({timezoneId:'America/New_York',viewport:{width:320,height:800}})
  try {
    const nextAt=Date.parse('2027-01-12T10:03:57Z')
    const t=testBall(0,Date.now())
    const f=deliver(null,1,'4',Date.now(),'five-over')
    const fixtures=[{...t,nextAt,test:{...t.test,interval:'Stumps'}},
      {...f,nextAt,state:{...f.state,done:true}}]
    await page.route('**/api/auth/refresh',r=>r.fulfill({status:401,json:{}}))
    await page.route('**/api/matches',r=>r.fulfill({json:{matches:fixtures.map(b=>({id:b.matchId,latest:b,recent:[b]}))}}))
    await page.routeWebSocket('**/ws?**',()=>{})
    await page.goto('/matches')
    await page.keyboard.press('Escape')
    await page.getByRole('button',{name:'Refresh'}).click()
    await expect(page.getByRole('button',{name:'Skip intro'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.fixture-ind-nz-test .resume-time')).toContainText(/Day 2 .*12 Jan.*3:33:57 pm IST/i)
    await expect(page.locator('.fixture-five-over .resume-time')).toContainText(/Play resumes .*12 Jan.*3:33:57 pm IST/i)
    await page.locator('.fixture-ind-nz-test').click()
    await expect(page.locator('#match-score .resume-time time')).toHaveAttribute('datetime',new Date(nextAt).toISOString())
    await expect(page.locator('.crowd-welcome')).toHaveCount(0)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
  } finally {await page.close()}
})

test('filter the fixture list and use the same fan features on each match',async({page})=>{
  const fixtures=[deliver(null,1,'1',Date.now(),'coast-cup'),deliver(null,1,'2',Date.now(),'five-over'),testBall(0,Date.now())]
  await page.route('**/api/matches',r=>r.fulfill({json:{matches:fixtures.map(b=>({id:b.matchId,latest:b,recent:[b]}))}}))
  await page.routeWebSocket('**/ws?**',()=>{})
  await page.setViewportSize({width:320,height:800})
  await page.goto('/matches')
  await expect(page.locator('main')).not.toContainText(/20.40|sec per ball|Fast demo/)
  await page.getByRole('button',{name:'5 overs'}).click()
  await expect(page.locator('.fixture')).toHaveCount(2)
  await page.getByRole('button',{name:'All'}).click()
  for(const {matchId} of fixtures){
    await page.locator('a[href="/matches/'+matchId+'"]').click()
    await expect(page.getByRole('heading',{name:'Ask the match'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Fan chat'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Fan leaderboard'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Attach Six sticker'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Predict the next over'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Ball by ball'})).toBeVisible()
    const key=matchId==='demo'?'/saved-score':'/saved-score/'+matchId
    await expect.poll(()=>page.evaluate(async path=>{
      const cached=await caches.match(path)
      return cached && (await cached.json()).matchId
    },key)).toBe(matchId)
    await page.getByRole('link',{name:'Matches',exact:true}).click()
    await expect(page.locator('.fixture')).toHaveCount(3)
    expect(await page.evaluate(()=>document.body.scrollWidth)).toBe(320)
  }
  await page.context().setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await page.getByRole('link',{name:'Bengaluru v Hyderabad'}).click()
  await expect(page.locator('#score')).toHaveText('2/0')
})
