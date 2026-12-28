import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/**', async route => {
    const endpoint = new URL(route.request().url()).pathname.split('/').pop()
    if (endpoint === 'refresh') return route.fulfill({ status: 401, json: { code: 'AUTH_REQUIRED' } })
    if (endpoint === 'signup') return route.fulfill({ json: {
      token: 'test-token',
      user: { name: 'Asha', email: 'asha@example.test', emailVerified: false,
        role: 'fan', publicName: 'Asha', anonymousAlias: 'Fan-1122', identityPreference: 'name' },
    } })
    if (endpoint === 'logout') return route.fulfill({ json: { ok: true } })
    return route.fulfill({ status: 401, json: { error: 'Check your email and password.' } })
  })
})

for (const width of [320, 390, 768, 1024, 1440]) {
  test('sign-in and signup at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width > 900 ? 900 : 790 })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(page.getByRole('link', { name: /Google/ })).toHaveAttribute('href', '/api/auth/google')
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: info.outputPath('login.png'), fullPage: true })
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByLabel('Display name').fill('Asha')
    await page.getByLabel('Email address').fill('asha@example.test')
    await page.getByLabel('Password', { exact: true }).fill('ExamplePass7!')
    await page.getByRole('button', { name: 'Show password' }).click()
    await expect(page.locator('#password')).toHaveAttribute('type', 'text')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('heading', { name: 'Your profile' })).toBeVisible()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  })
}

test('keyboard login and announced errors', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Email address').fill('asha@example.test')
  await page.getByLabel('Password', { exact: true }).fill('incorrect')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Check your email and password.')
})

test('a failed profile save stays on the form and a successful save opens matches',async({page})=>{
  const user={name:'Asha',email:'asha@example.test',role:'fan',publicName:'Asha',anonymousAlias:'Fan-1122',identityPreference:'name',emailVerified:true}
  await page.route('**/api/auth/refresh',r=>r.fulfill({json:{token:'access',user}}))
  await page.route('**/api/matches',r=>r.fulfill({json:{matches:[]}}))
  let attempts=0
  await page.route('**/api/auth/me',r=>{
    expect(r.request().method()).toBe('PATCH')
    expect(r.request().postDataJSON()).toMatchObject({identityPreference:'alias'})
    return ++attempts===1?r.fulfill({status:400,json:{error:'Please try again.'}}):
      r.fulfill({json:{user:{...user,identityPreference:'alias'}}})
  })
  await page.goto('/')
  await page.getByLabel('Show other fans').selectOption('alias')
  await page.getByRole('button',{name:'Save profile'}).click()
  await expect(page.getByRole('alert')).toContainText('Please try again.')
  await expect(page).toHaveURL(/\/$/)
  await page.getByRole('button',{name:'Save profile'}).click()
  await expect(page).toHaveURL(/\/matches$/)
  await expect(page.getByRole('heading',{name:'Matches'})).toBeVisible()
  await expect(page.locator('.crowd-welcome')).toHaveCount(0)
})

test('a verified fan explicitly approves Google linking before the proof is sent', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/api/auth/refresh', route => route.fulfill({ json: {
    token: 'access', user: { name: 'Asha', email: 'asha@example.test', role: 'fan', publicName: 'Asha',
      anonymousAlias: 'Fan-1122', identityPreference: 'name', emailVerified: true, canLinkGoogle: true },
  } }))
  await page.route('**/api/auth/link/google/start', route => {
    expect(route.request().postDataJSON()).toEqual({ password: 'TestPassword!', consent: true })
    return route.fulfill({ json: { clientId: 'client', nonce: 'test-nonce' } })
  })
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { id: {
      initialize(options) { this.options = options },
      renderButton(element) {
        if (this.options.nonce !== 'test-nonce') return
        const button = document.createElement('button')
        button.textContent = 'Choose Google account'
        button.onclick = () => this.options.callback({credential:'proof'})
        element.appendChild(button)
      }
    } } }`,
  }))
  await page.route('**/api/auth/link/google/finish', route => {
    expect(route.request().headers().authorization).toBe('Bearer access')
    expect(route.request().postDataJSON()).toEqual({ credential: 'proof' })
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Link Google' }).click()
  await page.getByLabel('Password', { exact: true }).fill('TestPassword!')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.locator('input[name=password]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Choose Google account' }).click()
  await expect(page.getByRole('status')).toContainText('Google linked')
  await expect(page.getByRole('button', { name: 'Link Google' })).toHaveCount(0)
})
