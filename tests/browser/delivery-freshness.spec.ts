import { expect, test } from '@playwright/test'
import { deliver } from '../../packages/cricket/demo'

test('an open silent socket marks the score delayed and a fresh ball clears the state', async ({ page }) => {
  await page.clock.install()
  await page.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: { code: 'AUTH_REQUIRED' } }))
  const initial = deliver(null, 20, '4')
  const fresh = deliver(initial.state, 21, '2')
  await page.route('**/api/matches', route => route.fulfill({ json: {
    matches: [{ id: 'demo', latest: initial, recent: [initial] }],
  } }))
  await page.route('**/api/matches/demo/chat', route => route.fulfill({
    json: { cycle: initial.cycle, messages: [] },
  }))
  let sendBall: (ball: ReturnType<typeof deliver>) => void = () => { throw Error('Socket is not open yet.') }
  await page.routeWebSocket(url => url.pathname === '/ws', route => {
    sendBall = ball => route.send(JSON.stringify(ball))
  })

  await page.goto('/matches/demo')
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await expect(page.locator('.score-total')).toContainText(`${initial.state.runs}/${initial.state.wickets}`)
  await page.clock.fastForward(10_001)
  await expect(page.locator('.connection-status')).toContainText('Updates are delayed')
  await expect(page.getByRole('region',{name:'Latest delivery'})).toContainText(`Sequence ${initial.seq}`)
  await expect(page.locator('.score-total')).toContainText(`${initial.state.runs}/${initial.state.wickets}`)

  sendBall(fresh)
  await expect(page.getByRole('region',{name:'Latest delivery'})).toContainText(`Sequence ${fresh.seq}`)
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await expect(page.locator('.connection-status')).not.toContainText('Updates are delayed')
})

test('ball delivery continues while chat history is still pending', async ({ page }) => {
  await page.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: { code: 'AUTH_REQUIRED' } }))
  const initial = deliver(null, 30, '1')
  const arriving = deliver(initial.state, 31, '6')
  let releaseChat!: () => void
  const waitingForRelease = new Promise<void>(resolve => { releaseChat = resolve })
  let chatRequestCount = 0
  let chatCompleted = false
  await page.route('**/api/matches', route => route.fulfill({ json: {
    matches: [{ id: 'demo', latest: initial, recent: [initial] }],
  } }))
  await page.route('**/api/matches/demo/chat', async route => {
    chatRequestCount++
    await waitingForRelease
    chatCompleted = true
    return route.fulfill({ json: { cycle: initial.cycle, messages: [] } })
  })
  await page.route('**/api/matches/demo/leaderboard', route => route.fulfill({ json: { leaderboard: [] } }))
  let sendBall: (ball: ReturnType<typeof deliver>) => void = () => { throw Error('Socket is not open yet.') }
  await page.routeWebSocket(url => url.pathname === '/ws', route => {
    sendBall = ball => route.send(JSON.stringify(ball))
  })

  try {
    await page.goto('/matches/demo')
    await expect(page.locator('.connection-status')).toContainText('Live connection')
    await expect.poll(() => chatRequestCount).toBe(1)
    sendBall(arriving)
    await expect(page.getByRole('region',{name:'Latest delivery'})).toContainText(`Sequence ${arriving.seq}`)
    await expect(page.locator('.score-total')).toContainText(`${arriving.state.runs}/${arriving.state.wickets}`)
    expect(chatCompleted).toBe(false)
  } finally {
    releaseChat()
  }
  await expect.poll(() => chatCompleted).toBe(true)
})
