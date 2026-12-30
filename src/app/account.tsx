'use client'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { call } from './api'
import { stopAlerts } from './pwa'
import { oops, toast } from './ui'

const TEXT = {
  login: { title: 'Welcome back', about: 'Log in to see your jobs and applications.', button: 'Log in' },
  signup: { title: 'Create your account', about: 'Add your details and resume once, then apply to fresh jobs with one click.', button: 'Create account' },
  reset: { title: 'Choose a new password', about: 'You will be logged out on every other device.', button: 'Save password' },
}

const go = (path: string) => { location.href = path }

export function AccountForm({ mode }: { mode: keyof typeof TEXT }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const t = TEXT[mode], fresh = mode !== 'login'
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      await call('account', 'POST', { action: mode, email: f.get('email'), password: f.get('password'), token: location.hash.slice(1) })
      go(mode === 'signup' ? '/profile' : '/')
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5 font-display text-xl font-bold"><img src="/icon.svg" alt="" className="size-9" />Job Hunt</div>
      <section className="surface p-5 sm:p-6">
        <h1 className="text-[1.75rem] leading-8 font-bold tracking-[-0.01em]">{t.title}</h1>
        <p className="mt-1.5 text-soft">{t.about}</p>
        <form className="mt-5 grid gap-4" onSubmit={send}>
          {mode !== 'reset' && <label><span className="text-[13px] text-soft">Email</span><input className="line" name="email" type="email" autoComplete="username" required autoFocus /></label>}
          <label><span className="text-[13px] text-soft">Password{fresh && ', at least 10 characters'}</span><input className="line" name="password" type="password" autoComplete={fresh ? 'new-password' : 'current-password'} minLength={fresh ? 10 : undefined} required /></label>
          {error && <p role="alert" className="rounded-lg bg-bad-wash px-3 py-2 text-bad">{error}</p>}
          {mode === 'signup' && <p className="text-[13px] text-soft">By creating an account you agree to how your data is used. Read the <Link className="underline underline-offset-4" href="/privacy">privacy page</Link>.</p>}
          <button className="btn btn-go w-full" disabled={busy}>{busy ? 'One moment...' : t.button}</button>
        </form>
      </section>
      {mode !== 'reset' && <p className="mt-4 text-center text-soft">{fresh ? 'Already have an account? ' : 'New here? '}<Link className="font-semibold text-fresh-deep underline underline-offset-4" href={fresh ? '/login' : '/signup'}>{fresh ? 'Log in' : 'Create an account'}</Link></p>}
    </main>
  )
}

export function AccountSettings({ email }: { email: string }) {
  const logout = () => stopAlerts().then(() => call('account', 'POST', { action: 'logout' })).then(() => go('/login'), oops)
  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    try { await call('account', 'POST', { action: 'password', old: f.get('old'), password: f.get('password') }); form.reset(); toast('Password changed. Other devices were logged out.') } catch (e) { oops(e) }
  }
  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    try { await call('account', 'POST', { action: 'delete', password: new FormData(e.currentTarget).get('password') }); await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription().then((sub) => sub?.unsubscribe()); go('/signup') } catch (e) { oops(e) }
  }
  return (
    <section className="surface mt-3 p-4 @2xl:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h2 className="text-base font-semibold tracking-tight">Account</h2><p className="mt-0.5 text-[13px] break-words text-soft">{email}</p></div>
        <div className="flex items-center gap-3"><Link className="text-[13px] text-soft underline underline-offset-4" href="/privacy">Privacy</Link><button className="btn" onClick={logout}>Log out</button></div>
      </div>
      <details className="mt-3 border-t border-line pt-3">
        <summary className="font-medium">Change password</summary>
        <form className="mt-3 grid max-w-sm gap-3" onSubmit={change}>
          <label><span className="text-[13px] text-soft">Current password</span><input className="line" name="old" type="password" autoComplete="current-password" required /></label>
          <label><span className="text-[13px] text-soft">New password, at least 10 characters</span><input className="line" name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
          <button className="btn justify-self-start">Change password</button>
        </form>
      </details>
      <details className="mt-3 border-t border-line pt-3">
        <summary className="font-medium text-bad">Delete account</summary>
        <p className="mt-2 max-w-prose text-[13px] text-soft">This removes your profile, resume, answers and application history from this app. It can't be undone. Applications you already sent stay with the companies.</p>
        <form className="mt-3 grid max-w-sm gap-3" onSubmit={remove}>
          <label><span className="text-[13px] text-soft">Your password</span><input className="line" name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn justify-self-start text-bad">Delete my account</button>
        </form>
      </details>
    </section>
  )
}
