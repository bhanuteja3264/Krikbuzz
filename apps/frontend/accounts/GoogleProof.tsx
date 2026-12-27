import { useEffect, useRef, useState } from 'react'

export type LinkChallenge = { clientId: string, nonce: string }
type GoogleButton = {
  initialize: (options: {
    client_id: string, nonce: string, auto_select: false,
    callback: (response: { credential: string }) => void,
  }) => void
  renderButton: (element: HTMLElement, options: object) => void
}

export function GoogleProof({ challenge, onProof }: {
  challenge: LinkChallenge, onProof: (credential: string) => void,
}) {
  const target = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const callback = useRef(onProof)
  useEffect(() => { callback.current = onProof }, [onProof])
  useEffect(() => {
    const element = target.current!
    let active = true
    const script = document.createElement('script')
    const fail = () => { if (active) setState('failed') }
    const timeout = window.setTimeout(fail, 12000)
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.referrerPolicy = 'no-referrer-when-downgrade'
    script.onerror = fail
    script.onload = () => {
      if (!active) return
      window.clearTimeout(timeout)
      const { google } = window as Window & { google?: { accounts: { id: GoogleButton } } }
      if (!google) return fail()
      const button = google.accounts.id
      button.initialize({
        client_id: challenge.clientId, nonce: challenge.nonce, auto_select: false,
        callback: ({ credential }) => { if (active && credential) callback.current(credential) },
      })
      button.renderButton(element, { theme: 'outline', size: 'large', text: 'continue_with', width: Math.min(320, element.clientWidth) })
      setState('ready')
    }
    document.head.appendChild(script)
    return () => {
      active = false
      window.clearTimeout(timeout)
      script.remove()
      element.replaceChildren()
    }
  }, [challenge])
  return <>
    {state === 'loading' && <p role="status">Loading Google…</p>}
    {state === 'failed' && <p role="alert">Could not load Google. Return to your profile and try again.</p>}
    <div ref={target} className="flex justify-center"/>
  </>
}
