import { expect, test } from '@playwright/test'
import { deliver } from '../../packages/cricket/demo'

test('scorecard receives async commentary updates and presents grounded Ask results/errors', async ({ page }) => {
  const ball = deliver(null, 42, '4')
  await page.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: { code: 'AUTH_REQUIRED' } }))
  await page.route('**/api/matches', route => route.fulfill({ json: {
    matches: [{ id: 'demo', latest: ball, recent: [ball] }],
  } }))
  await page.route('**/api/matches/demo/chat', route => route.fulfill({ json: { cycle: 1, messages: [] } }))
  await page.route('**/api/matches/demo/leaderboard', route => route.fulfill({ json: { leaderboard: [] } }))
  await page.route('**/api/matches/demo/ask', async route => {
    const body = route.request().postDataJSON() as { question: string, cycle: number }
    expect(body.cycle).toBe(1)
    if (body.question.includes('unavailable')) {
      return route.fulfill({ status: 503, json: { code: 'MATCH_DATA_UNAVAILABLE', error: 'Stored match data is unavailable.' } })
    }
    if (body.question.includes('weather')) {
      return route.fulfill({ status: 422, json: { code: 'QUESTION_UNSUPPORTED', error: 'I can only answer questions supported by stored match statistics.' } })
    }
    return route.fulfill({ json: {
      answer: 'A. Kale and R. Patel are tied as the top scorer in cycle 1 with 4 batter runs.',
      cycle: 1, innings: null, source: 'stored-deliveries',
    } })
  })
  await page.routeWebSocket(url => url.pathname === '/ws', socket => {
    setTimeout(() => socket.send(JSON.stringify({
      type: 'commentary', matchId: 'demo', cycle: 1, seq: 42, text: 'Generated from this ball only.',
    })), 50)
  })

  await page.goto('/matches/demo')
  await expect(page.getByRole('heading', { name: 'Ask the match' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Latest delivery' })
    .getByText('Generated from this ball only.')).toBeVisible()

  await page.getByLabel('Your question').fill('Who is the top scorer?')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(page.locator('.ask-answer')).toContainText('tied as the top scorer')

  await page.getByLabel('Your question').fill('What is the weather?')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(page.getByRole('alert')).toContainText('stored match statistics')

  await page.getByLabel('Your question').fill('Is the answer unavailable?')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(page.getByRole('alert')).toContainText('Stored match data is unavailable')
})
