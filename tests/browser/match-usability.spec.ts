import { expect, test } from '@playwright/test'
import { deliver } from '../../packages/cricket/demo'

test('320px match view keeps score during interruption and replays missed balls in sequence', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  const first = deliver(null, 10, '1')
  const beforeReconnect = deliver(first.state, 11, '4')
  const missedOne = deliver(beforeReconnect.state, 12, '2')
  const missedTwo = deliver(missedOne.state, 13, '1')
  const connections: string[] = []

  await page.route('**/api/auth/refresh', route => route.fulfill({ json: { token: 'fan-token' } }))
  await page.route('**/api/matches', route => route.fulfill({ json: {
    matches: [{ id: 'demo', latest: first, recent: [first] }],
  } }))
  await page.route('**/api/matches/demo/chat', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { cycle: first.cycle, messages: [] } })
    const text = (route.request().postDataJSON() as { text: string }).text
    return route.fulfill({ status: 201, json: { message: {
      type: 'chat', id: 'chat-keyboard', matchId: 'demo', cycle: first.cycle,
      publicName: 'Fan 101', text, createdAt: new Date().toISOString(),
    } } })
  })
  await page.route('**/api/matches/demo/leaderboard', route => route.fulfill({ json: { leaderboard: [] } }))
  await page.route('**/api/matches/demo/predictions', route => route.fulfill({ json: { prediction: { ok: true } } }))
  await page.route('**/api/matches/demo/ask', route => route.fulfill({ json: {
    answer: 'The answer is grounded in stored deliveries.',
  } }))
  await page.routeWebSocket(url => url.pathname === '/ws', route => {
    const attempt = connections.length
    connections.push(route.url())
    setTimeout(() => {
      if (attempt === 0) route.send(JSON.stringify(beforeReconnect))
      else if (attempt === 1) {
        route.send(JSON.stringify(missedOne))
        route.send(JSON.stringify(missedTwo))
      }
    }, 20)
  })

  await page.goto('/matches/demo')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to live score' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#match-score')).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Ask the match' })).toBeVisible()
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await expect(page.getByRole('heading', { name: 'Latest delivery' })).toBeVisible()
  await expect(page.locator('.current-over')).toContainText('Current over')
  await expect(page.getByLabel('Your question')).toBeVisible()
  await expect(page.getByLabel('Message')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Expected runs in the next over' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(await page.evaluate(() => ['#match-score', '.connection-status', '.latest-delivery'].every(selector => {
    const bounds = document.querySelector(selector)?.getBoundingClientRect()
    return bounds !== undefined && bounds !== null && bounds.top >= 0 && bounds.bottom <= innerHeight
  }))).toBe(true)

  await expect(page.getByRole('region',{name:'Latest delivery'})).toContainText(`Sequence ${beforeReconnect.seq}`)
  await expect(page.locator('.score-total')).toContainText(`${beforeReconnect.state.runs}/${beforeReconnect.state.wickets}`)
  await page.context().setOffline(true)
  await expect(page.locator('.connection-status')).toContainText('Connection interrupted. Reconnecting')
  await expect(page.getByRole('region',{name:'Latest delivery'})).toContainText(`Sequence ${beforeReconnect.seq}`)
  await expect(page.locator('.score-total')).toContainText(`${beforeReconnect.state.runs}/${beforeReconnect.state.wickets}`)
  await page.context().setOffline(false)

  await expect.poll(() => connections.length).toBe(2)
  expect(new URL(connections[1]).searchParams.get('since')).toBe(String(beforeReconnect.seq))
  await expect(page.getByRole('region',{name:'Latest delivery'})).toContainText(`Sequence ${missedTwo.seq}`)
  await expect(page.locator('.score-total')).toContainText(`${missedTwo.state.runs}/${missedTwo.state.wickets}`)
  await expect(page.locator('.connection-status')).toContainText('Live connection')
  await expect.poll(() => page.locator('.deliveries:not(.predictions) li[data-seq]')
    .evaluateAll(items => items.map(item => Number(item.getAttribute('data-seq')))))
    .toEqual([13, 12, 11, 10])

  const prediction = page.getByRole('button', { name: 'Predict 0-5 runs in the next over' })
  await prediction.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.predictions [role=status]')).toContainText('Prediction saved: 0-5 runs.')
  const question = page.getByLabel('Your question')
  await question.fill('Who is the top scorer?')
  await question.press('Enter')
  await expect(page.locator('.ask-answer')).toContainText('grounded in stored deliveries')
  const chat = page.getByLabel('Message')
  await chat.fill('Keyboard chat message')
  await chat.press('Enter')
  await expect(page.getByRole('region', { name: 'Fan chat' }).getByText('Keyboard chat message')).toBeVisible()
})
