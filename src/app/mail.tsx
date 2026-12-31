'use client'
import { useEffect, type FormEvent } from 'react'
import type { MailState } from '@/lib/mail'
import { call, since, useApi } from './api'
import { Notice, oops, toast } from './ui'

const A = ({ href, children }: { href: string; children: string }) => <a className="font-semibold text-fresh-deep underline underline-offset-4" href={href} target="_blank" rel="noreferrer">{children}</a>

export function MailSettings({ email }: { email: string }) {
  const { data, load } = useApi<MailState & { allowed: boolean }>('mail', (d) => (d?.reading ? 5000 : 60_000))
  const ready = !!data
  // the Tracking page links here
  useEffect(() => { if (ready && location.hash === '#email') document.getElementById('email')?.scrollIntoView({ block: 'center' }) }, [ready])
  if (!data?.allowed) return null
  const on = data.connected && !data.stopped

  async function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    try { await call('mail', 'POST', { address: f.get('address'), password: f.get('app-password') }); form.reset(); toast('Your email is connected. Tracking fills up in a minute.'); await load() } catch (e) { oops(e) }
  }
  async function off() {
    try { await call('mail', 'DELETE'); toast('Disconnected. The app password was deleted here.'); await load() } catch (e) { oops(e) }
  }
  return (
    <section id="email" className="surface mt-3 scroll-mt-20 p-4 @2xl:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0"><h2 className="text-base font-semibold tracking-tight">Job emails</h2>
          <p className="mt-0.5 max-w-prose text-[13px] break-words text-soft">{on ? `${data.address}, ${data.reading ? 'reading now' : data.checkedAt ? `checked ${since(data.checkedAt)}` : 'not read yet'}` : 'Finds replies from companies in your Gmail and updates Tracking.'}</p></div>
        {on && <div className="flex items-center gap-2"><span className="pill bg-sent-wash text-sent">Connected</span><button className="btn" onClick={off}>Disconnect</button></div>}
      </div>
      {data.error && <div className="mt-3 -mb-4"><Notice>{data.error}</Notice></div>}
      {!on && <>
        <ol className="mt-4 grid max-w-prose list-decimal gap-1.5 pl-5 text-[13px]">
          <li>Turn on <A href="https://myaccount.google.com/signinoptions/twosv">2-Step Verification</A> in your Google account, if it is off.</li>
          <li>Open <A href="https://myaccount.google.com/apppasswords">App passwords</A>, type the name Job Hunt and press Create.</li>
          <li>Copy the 16 letters Google shows and paste them here.</li>
        </ol>
        <form className="mt-4 grid max-w-xl items-end gap-3 @xl:grid-cols-[1fr_1fr_auto]" onSubmit={connect}>
          <label className="min-w-0"><span className="text-[13px] text-soft">Gmail address</span><input className="line" name="address" type="email" autoComplete="off" required defaultValue={data.address || email} /></label>
          <label className="min-w-0"><span className="text-[13px] text-soft">App password</span><input className="line" name="app-password" type="password" autoComplete="off" required /></label>
          <button className="btn btn-main">Connect</button>
        </form>
        <p className="mt-3 max-w-prose text-[13px] text-soft">It only reads, and nothing is changed or sent. Only emails about jobs you applied to are saved. The app password is stored encrypted, and you can delete it in your Google account at any time.</p>
      </>}
    </section>
  )
}
