import { expect, test } from '@playwright/test'
import { deliver } from '../../packages/cricket/demo'

test('two fan sessions share approved chat but not blocked messages or a sixth rapid post', async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()])
  const sockets: Array<{ send: (message: string) => void }> = []
  const attempts = new Map<string, number>()
  let nextId = 0
  const snapshot = deliver(null, 1, '0')
  const setup = async (context: typeof contexts[number], bearer: string, publicName: string) => {
    const page = await context.newPage()
    await page.route('**/api/auth/refresh', route => route.fulfill({ json: { token: bearer } }))
    await page.route('**/api/matches', route => route.fulfill({ json: {
      matches: [{ id: 'demo', recent: [snapshot], latest: snapshot }],
    } }))
    await page.route('**/api/matches/demo/chat', async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { cycle: 1, messages: [] } })
      const text = (route.request().postDataJSON() as { text: string }).text
      if (text.includes('abusive')) {
        attempts.set(bearer, (attempts.get(bearer) ?? 0) + 1)
        return route.fulfill({ status: 422, json: { code: 'CHAT_REJECTED', error: 'That message was blocked by the chat guidelines.' } })
      }
      const count = (attempts.get(bearer) ?? 0) + 1
      attempts.set(bearer, count)
      if (count > 5) {
        return route.fulfill({
          status: 429, headers: { 'Retry-After': '10' },
          json: { code: 'CHAT_RATE_LIMIT', error: 'You can send five messages every 10 seconds. Try again in 10 seconds.' },
        })
      }
      const message = {
        type: 'chat', id: `message-${++nextId}`, matchId: 'demo', cycle: 1,
        publicName, text, createdAt: new Date().toISOString(),
      }
      for (const socket of sockets) socket.send(JSON.stringify(message))
      return route.fulfill({ status: 201, json: { message } })
    })
    await page.routeWebSocket(url => url.pathname === '/ws', socket => sockets.push(socket))
    await page.goto('/matches/demo')
    await expect(page.getByRole('heading', { name: 'Fan chat' })).toBeVisible()
    return page
  }
  try {
    const first = await setup(contexts[0], 'fan-one-token', 'Fan One')
    const second = await setup(contexts[1], 'fan-two-token', 'Fan Two')
    await expect.poll(() => sockets.length).toBe(2)
    await first.getByLabel('Message').fill('Great innings!')
    await first.getByRole('button', { name: 'Send' }).click()
    await expect(first.getByText('Great innings!')).toBeVisible()
    await expect(second.getByText('Great innings!')).toBeVisible()
    await expect(second.getByText('Fan One')).toBeVisible()

    await second.getByLabel('Message').fill('abusive mock message')
    await second.getByRole('button', { name: 'Send' }).click()
    await expect(second.getByRole('region', { name: 'Fan chat' }).getByRole('alert')).toContainText('blocked')
    await expect(first.getByText('abusive mock message')).toHaveCount(0)
    await expect(second.getByText('abusive mock message')).toHaveCount(0)

    for (let index = 2; index <= 5; index++) {
      await first.getByLabel('Message').fill(`Accepted ${index}`)
      await first.getByRole('button', { name: 'Send' }).click()
      await expect(first.getByText(`Accepted ${index}`)).toBeVisible()
    }
    await first.getByLabel('Message').fill('Sixth post')
    await first.getByRole('button', { name: 'Send' }).click()
    await expect(first.getByRole('region', { name: 'Fan chat' }).getByRole('alert')).toContainText('five messages')
    await expect(second.getByText('Sixth post')).toHaveCount(0)
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
