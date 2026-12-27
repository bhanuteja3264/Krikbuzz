import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BowlingLoader } from '../matches/CricketMotion'
import { ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, Mail, UserRound } from 'lucide-react'
import { Brand } from '../Stadium'
import { GoogleProof, type LinkChallenge } from './GoogleProof'

type User = {
  name: string, email: string, role: string, emailVerified: boolean, canLinkGoogle?: boolean,
  canModerateChat?: boolean, anonymousAlias: string, publicName: string, identityPreference: 'name' | 'alias',
}
type Session = { token: string, user: User }
type Page = 'login' | 'signup' | 'forgot' | 'reset' | 'confirm' | 'profile' | 'verify' | 'link' | 'choose'
const pages = {
  login: ['Welcome back', 'Sign in to your Krikbuzz Live account.', 'Sign in'],
  signup: ['Create account', 'Join the Krikbuzz Live community.', 'Create account'],
  forgot: ['Forgot password?', 'Enter your verified email to get a reset code.', 'Send reset code'],
  reset: ['Reset password', 'If your address is eligible, check your inbox for a code.', 'Reset password'],
  confirm: ['Check your email', 'Enter your signup code to activate your account.', 'Confirm email'],
  profile: ['Your profile', 'Choose how other fans see you.', 'Save profile'],
  verify: ['Verify email', 'Enter the code from your inbox to enable email recovery.', 'Verify email'],
  link: ['Link Google', 'Confirm your password to add a second way to sign in.', 'Continue'],
  choose: ['Confirm with Google', 'Choose your matching Google account within five minutes.', ''],
}

class RequestError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) { super(message) }
}
async function request<T>(route: string, data?: object, token?: string): Promise<T> {
  const res = await fetch('/api/auth/' + route, {
    method: route === 'me' ? 'PATCH' : 'POST',
    headers: { ...(data && { 'Content-Type': 'application/json' }), ...(token && { Authorization: 'Bearer ' + token }) },
    body: data && JSON.stringify(data), signal: AbortSignal.timeout(15000),
  })
  const result = await res.json()
  if (!res.ok) throw new RequestError(result.error || 'Try again later.', result.code, res.status)
  return result
}

function Google() {
  return <a className="google flex items-center justify-center gap-3" href="/api/auth/google">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
      <path fill="#4285f4" d="M23 12.3q0-1.2-.22-2.3H12v4.4h6.2a5.35 5.35 0 0 1-2.28 3.5l3.7 2.85Q23 17.7 23 12.3"/>
      <path fill="#34a853" d="M12 23.5q4.6 0 7.62-2.75l-3.7-2.85c-3.65 2.4-8.9.67-10.45-3.7l-3.8 2.93Q4.9 23.5 12 23.5"/>
      <path fill="#fbbc05" d="M5.47 14.2a7 7 0 0 1 0-4.4L1.67 6.87a11.6 11.6 0 0 0 0 10.26Z"/>
      <path fill="#ea4335" d="M5.47 9.8c1.55-4.4 7.28-6.34 11.03-2.9l3.3-3.3Q16.77.5 12 .5 4.9.5 1.67 6.87Z"/>
    </svg>Continue with Google
  </a>
}

export function AccountPage() {
  const [page, setPage] = useState<Page>('login')
  const [session, setSession] = useState<Session>()
  const [challenge, setChallenge] = useState<LinkChallenge>()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [email, setEmail] = useState('')
  const [visible, setVisible] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const [title, intro, submit] = pages[page]
  const user = session?.user

  function go(next: Page, message = '') {
    if (next !== 'choose') setChallenge(undefined)
    setPage(next)
    setVisible(false)
    setError('')
    setNote(message)
  }
  function enter(result: Session, message = '') {
    setSession(result)
    go('profile', message)
  }
  useEffect(() => {
    const failed = new URLSearchParams(location.search).get('auth') === 'failed'
    if (failed) history.replaceState({}, '', '/')
    request<Session>('refresh').then(data => enter(data)).catch(e => {
      if (e.status !== 401) setError(e instanceof RequestError ? e.message : 'Could not reach Krikbuzz. Check your connection.')
    }).finally(() => {
      if (failed) setError('Google sign-in did not finish. Please try again.')
      setLoading(false)
    })
  }, [])
  useEffect(() => {
    document.title = title + ' · Krikbuzz Live'
    heading.current?.focus()
  }, [title])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNote('')
    try { await action() }
    catch (e) {
      if (e instanceof RequestError && e.code === 'CONFIRM_EMAIL') go('confirm')
      else {
        if (e instanceof RequestError && session && (e.status === 401 || e.code === 'BANNED')) {
          setSession(undefined)
          go('login')
        }
        setError(e instanceof RequestError ? e.message : 'Could not reach Krikbuzz. Check your connection and try again.')
      }
    } finally { setBusy(false) }
  }
  async function protectedRequest<T>(action: string, data?: object) {
    try { return await request<T>(action, data, session?.token) }
    catch (e) {
      if (!(e instanceof RequestError) || e.status !== 401) throw e
      const fresh = await request<Session>('refresh')
      setSession(fresh)
      return request<T>(action, data, fresh.token)
    }
  }
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => {
      switch (page) {
        case 'login': case 'signup': enter(await request(page, form)); break
        case 'forgot': await request('forgot', form); go('reset'); break
        case 'confirm': case 'reset':
          await request(page, { ...form, email })
          go('login', page === 'confirm' ? 'Email confirmed. Sign in to continue.' : 'Password updated. Sign in to continue.')
          break
        case 'profile': {
          const { user } = await protectedRequest<{user: User}>('me', form)
          setSession(prev => prev && { ...prev, user: { ...prev.user, ...user } })
          setNote('Profile saved.')
          break
        }
        case 'verify':
          await protectedRequest('verify', form)
          enter(await request<Session>('refresh'), 'Your email is verified.')
          break
        case 'link':
          setChallenge(await protectedRequest<LinkChallenge>('link/google/start', {
            password: form.password, consent: form.consent === 'on',
          }))
          go('choose')
          break
      }
    })
  }
  function proveGoogle(credential: string) {
    void run(async () => {
      try {
        await request('link/google/finish', { credential }, session?.token)
        setSession(prev => prev && { ...prev, user: { ...prev.user, canLinkGoogle: false } })
        go('profile', 'Google linked. You can now sign in with either method.')
      } catch (e) {
        go('profile')
        throw e
      }
    })
  }
  const main = page === 'login' || page === 'signup'
  const createPassword = page === 'signup' || page === 'reset'
  return <main className="shell grid">
    <Brand/>
    <section className="panel flex items-center justify-center" aria-labelledby="title">
      <BowlingLoader ready={!loading} label="Checking your session…"/>
      {!loading && <div className="content w-full">
        <h1 id="title" ref={heading} tabIndex={-1}>{title}</h1>
        <p className="intro">{intro}</p>
        <a className="link block mb-4" href="/matches">Browse live matches →</a>
          {main && <><Google/><div className="divider flex items-center gap-4">or use email</div></>}
        <form key={page} onSubmit={handleSubmit} aria-busy={busy}>
          <fieldset disabled={busy} className="grid gap-4">
            {page === 'profile' && user && <div className="account">
              <strong>{user.publicName}</strong> · {user.role}
              <p>{user.email}</p>
              {(user.role === 'admin' || user.canModerateChat) &&
                <a className="link block mt-2" href="/admin">Open staff dashboard</a>}
              {user.emailVerified ? 'Email verified' :
                <button type="button" className="link" onClick={() => run(async () => {
                  await protectedRequest('verification')
                  go('verify')
                })}>Verify email for account recovery</button>}
              {user.canLinkGoogle && <button type="button" className="link block mt-2" onClick={() => go('link')}>
                Link Google
              </button>}
            </div>}
            {(page === 'link' || page === 'choose') && <div className="account">{user?.email}</div>}
            {page === 'link' && <label className="consent">
              <input type="checkbox" required name="consent"/>
              <span>I want to let the Google account with this email sign in to my Krikbuzz profile. Existing profiles stay separate.</span>
            </label>}
            {page === 'choose' && challenge && !busy && <GoogleProof challenge={challenge} onProof={proveGoogle}/>}
            {page === 'choose' && busy && <p role="status">Linking your account…</p>}
            {(page === 'signup' || page === 'profile') && <label>Display name
              <span className="field"><UserRound/><input required name="name" autoComplete="name"
                defaultValue={user?.name} maxLength={60} placeholder="Your name" pattern=".*\S.*"/></span>
            </label>}
            {page === 'profile' && user && <label>Show other fans
              <select name="identityPreference" defaultValue={user.identityPreference}>
                <option value="name">My display name</option>
                <option value="alias">My alias · {user.anonymousAlias}</option>
              </select></label>}
            {(main || page === 'forgot') && <label>Email address
              <span className="field"><Mail/><input type="email" name="email" required autoComplete="email"
                placeholder="you@example.com" maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></span>
            </label>}
            {['confirm', 'reset', 'verify'].includes(page) && <label>Email code
              <span className="field"><KeyRound/><input required inputMode="numeric" pattern="[0-9]{6,8}"
                name="code" autoComplete="one-time-code" placeholder="Enter the code"/></span>
            </label>}
            {(main || page === 'reset' || page === 'link') && <div>
              <div className="flex justify-between items-center">
                <label htmlFor="password">{page === 'reset' ? 'New password' : 'Password'}</label>
                {page === 'login' && <button className="link" type="button" onClick={() => go('forgot')}>Forgot password?</button>}
              </div>
              <div className="field"><LockKeyhole/><input id="password" type={visible ? 'text' : 'password'}
                name="password" required autoComplete={createPassword ? 'new-password' : 'current-password'}
                minLength={createPassword ? 8 : 1} maxLength={256} placeholder={createPassword ? 'Create a password' : 'Enter your password'}/>
                <button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>
                  {visible ? <EyeOff/> : <Eye/>}
                </button>
              </div>
              {createPassword && <p className="hint">Use 8+ characters with uppercase, lowercase, a number and a symbol.</p>}
            </div>}
            {error && <p role="alert">{error}</p>}
            {note && <p role="status">{note}</p>}
            {page !== 'choose' && <button className="primary flex items-center justify-center gap-2">
              {busy ? 'Please wait…' : submit} <ArrowRight size={19}/>
            </button>}
          </fieldset>
        </form>
        <div className="foot text-center">
          {main ? <>{page === 'login' ? 'New to Krikbuzz?' : 'Already have an account?'}{' '}
            <button disabled={busy} className="link" onClick={() => go(page === 'login' ? 'signup' : 'login')}>
              {page === 'login' ? 'Create account' : 'Sign in'}
            </button></> :
            page === 'profile' ? <button className="link" disabled={busy} onClick={() => run(async () => {
              try { await request('logout', undefined, session?.token) }
              finally { setSession(undefined); setEmail(''); go('login') }
            })}>Sign out</button> :
              <button className="link" disabled={busy} onClick={() => {
                if (page === 'choose') void request('link/google/cancel', undefined, session?.token).catch(() => {})
                go(user ? 'profile' : 'login')
              }}>
                {user ? 'Back to profile' : 'Back to sign in'}</button>}
          {page === 'confirm' && <button className="link ml-4" disabled={busy} onClick={() => run(async () => {
            await request('resend', { email })
            setNote('Check your inbox for a new code.')
          })}>Resend code</button>}
        </div>
      </div>}
    </section>
  </main>
}
