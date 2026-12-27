import { expect, test } from '@playwright/test'
import { deliver } from '../../packages/cricket/demo'

test('mobile admin dashboard shows live state and staff actions report completion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const first = deliver(null, 41, '4')
  const next = deliver(first.state, 42, '0')
  const snapshot = {
    matchId: 'demo', cycle: first.cycle, innings: first.innings,
    score: { runs: first.state.runs, wickets: first.state.wickets, legalBalls: first.state.legalBalls,
      overs: `${Math.floor(first.state.legalBalls / 6)}.${first.state.legalBalls % 6}`, complete: first.state.done },
    latestBall: first,
  }
  await page.route('**/api/auth/refresh', route => route.fulfill({ json: {
    token: 'admin-token', user: { role: 'admin', canModerateChat: false },
  } }))
  await page.route('**/api/admin/matches/demo', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/matches/demo/chat/moderation**', route => route.fulfill({ json: { messages: [{
    id: 'message-1', cycle: first.cycle, publicName: 'Fan-101', text: 'Good over!',
    createdAt: new Date().toISOString(), userId: '10000000-0000-4000-8000-000000000001',
    moderationStatus: 'approved', chatMutedUntil: null,
  }] } }))
  await page.route('**/api/matches/demo/simulate', route => route.fulfill({ json: {
    ...snapshot, advanced: true, latestBall: next, cycle: next.cycle,
  } }))
  await page.route('**/api/matches/demo/chat/message-1', route => route.fulfill({ json: { ok: true } }))
  await page.route('**/api/moderation/users/**/chat-mute', route => {
    expect(route.request().method()).toBe('PATCH')
    return route.fulfill({ json: { chatMutedUntil: new Date(Date.now() + 60_000).toISOString() } })
  })

  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Demo match' })).toBeVisible()
  await expect(page.getByText(`Cycle`, { exact: true })).toBeVisible()
  await expect(page.getByText(`sequence ${first.seq}`)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  await page.getByRole('button', { name: 'Simulate one delivery' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('Manual delivery added.')
  await expect(page.getByText(`sequence ${next.seq}`)).toBeVisible()

  await page.getByRole('button', { name: "Remove Fan-101's message" }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('Message removed and audit recorded.')
  await page.getByRole('button', { name: 'Mute Fan-101 for 1 hour' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('Chat muted for 1 hour and audit recorded.')
})
