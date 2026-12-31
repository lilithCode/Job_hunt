'use client'
import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import type { Settings } from '@/lib/types'
import { AccountSettings } from '../account'
import { call, plural, since, useApi } from '../api'
import { MailSettings } from '../mail'
import { PwaControls } from '../pwa'
import { Heading, Loading, Notice, oops, toast } from '../ui'

type Source = { id: string; label: string; home: string; every?: number; companies?: number; checked_at?: number; found?: number; error?: string }
type Limits = { guard: boolean; disk: { used: number; total: number; share: number }; meters: { id: string; label: string; month: boolean; limit: number; stop: number; used: number }[] }
type Data = { settings: Omit<Settings, 'rapidApiKey' | 'search'>; dailyMax: number; owner: boolean; email: string; hasKey: boolean; browser: string | null; limits: Limits | null; sources: Source[] }

const NUMBERS = [
  ['dailyLimit', 'Applications per day', ''],
  ['perCompany', 'Applications per company', '0 means no limit.'],
  ['perCompanyDays', 'Days before applying to a company again', ''],
] as const

export default function SettingsPage() {
  const { data, error, load, setData } = useApi<Data>('settings', 60_000)
  const [key, setKey] = useState('')
  if (!data) return <Loading title="Settings" error={error} />
  const s = data.settings
  async function save(patch: Partial<Settings>) {
    setData((d) => d && { ...d, settings: { ...d.settings, ...patch } })
    try { await call('settings', 'PUT', patch); toast('Saved'); await load() } catch (e) { oops(e) }
  }
  // flips back when the profile is not ready yet
  async function auto(on: boolean) {
    try { await call('settings', 'PUT', { autoApply: on }); toast(on ? 'On. The next new match is sent for you.' : 'Off. Nothing is sent until you press Apply.') } catch (e) { oops(e) }
    await load()
  }
  return (
    <>
      <Heading title="Settings" />
      {!data.browser && <Notice>Chrome was not found, so the app can't fill forms. Install Google Chrome, then restart the app.</Notice>}

      <section id="auto" className="surface mb-3 scroll-mt-20 px-4 py-2 @2xl:px-5">
        <label className="flex min-h-13 items-center justify-between gap-4 py-2">
          <span className="min-w-0"><h2 className="text-base font-semibold tracking-tight">Apply automatically</h2>
            <span className="mt-0.5 block max-w-prose text-[13px] text-soft">{s.autoApply ? 'On. New jobs that match your filters are sent as soon as they are found, without asking you.' : 'Off. Turn it on to send new jobs that match your filters as soon as they are found, without asking you.'}</span></span>
          <input type="checkbox" role="switch" checked={s.autoApply} onChange={(e) => auto(e.target.checked)} />
        </label>
        {s.autoApply && <div className="border-t border-line py-3 text-[13px] text-soft"><p className="max-w-prose">It uses the filters on the <Link href="/" className="underline underline-offset-4">Jobs</Link> page and the limits below. Jobs with a new question wait for you in <Link href="/questions" className="underline underline-offset-4">Questions</Link>.</p></div>}
      </section>

      <PwaControls />
      <MailSettings email={data.email} />

      <section className="surface mt-3 px-4 pt-4 pb-1 @2xl:px-5">
        <h2 className="pb-1 text-base font-semibold tracking-tight">Application preferences</h2>
        <div className="divide-y divide-line">
        {NUMBERS.map(([k, label, hint]) => (
          <label key={k} className="flex min-w-0 items-center justify-between gap-4 py-2.5"><span className="min-w-0 font-medium">{label}{(hint || k === 'dailyLimit') && <span className="block max-w-prose text-[13px] font-normal text-soft">{hint || `Up to ${data.dailyMax}.`}</span>}</span>
            <input key={s[k]} type="number" className="line mt-0! w-20! shrink-0 text-right tabular-nums" defaultValue={s[k]} onBlur={(e) => { if (Number(e.target.value) !== s[k]) void save({ [k]: Number(e.target.value) }) }} /></label>
        ))}
        <Switch on={s.acceptTerms} set={(v) => save({ acceptTerms: v })} label="Accept required privacy notices" hint="Only privacy acknowledgements are selected." />
        <Switch on={s.sendCoverLetter} set={(v) => save({ sendCoverLetter: v })} label="Add my cover letter when there is a box for it" />
        </div>
      </section>

      {data.owner && <section className="surface mt-3 p-4 @2xl:p-5">
        <h2 className="text-base font-semibold tracking-tight">LinkedIn and Indeed feed</h2>
        <p className="mt-0.5 max-w-prose text-[13px] text-soft">Only you see this. One JSearch key finds jobs for everyone. Applications on LinkedIn and Indeed still need to be submitted on those sites.</p>
        {!data.hasKey && <p className="mt-3 text-[13px] text-soft">Get a key from <a className="font-semibold text-fresh-deep underline underline-offset-4" href="https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch" target="_blank" rel="noreferrer">JSearch on RapidAPI</a>, then save it here.</p>}
        <form className="mt-4 flex max-w-xl items-end gap-3" onSubmit={(e) => { e.preventDefault(); void save({ rapidApiKey: key }); setKey('') }}>
          <label className="min-w-0 grow"><span className="text-[13px] text-soft">{data.hasKey ? 'A key is saved. Paste a new one to replace it' : 'JSearch key'}</span><input className="line" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <button className="btn" disabled={!key.trim()}>Save key</button>
        </form>
        {data.hasKey && <button className="btn-text mt-1 -ml-2.5" onClick={() => save({ rapidApiKey: '' })}>Remove the key</button>}
      </section>}

      <details className="surface group mt-3">
        <summary className="press flex min-h-13 rounded-[13px] items-center justify-between gap-3 px-4 font-semibold @2xl:px-5"><span className="flex items-center gap-2">Job sources<span className="pill bg-ink/6 text-soft">{data.sources.length}</span></span><span className="disc"><ChevronDown aria-hidden /></span></summary>
        <p className="border-t border-line px-4 pt-4 text-[13px] text-soft @2xl:px-5">Turn off a source to hide its jobs from your list.</p>
        <ul className="divide-y divide-line px-4 pb-1 @2xl:px-5">{data.sources.map((x) => {
          const on = !s.offSources.includes(x.id), needsKey = x.id === 'jsearch' && !data.hasKey
          return (
            <li key={x.id}>
              <Switch on={on && !needsKey} disabled={needsKey} set={(v) => save({ offSources: v ? s.offSources.filter((o) => o !== x.id) : [...s.offSources, x.id] })} label={x.label}
                hint={needsKey ? 'Not set up yet' : x.error || [x.companies && plural(x.companies, 'company page'), x.checked_at ? `read ${since(x.checked_at)}, ${plural(x.found || 0, 'job')}` : 'not read yet', x.every && `every ${x.every < 60 ? `${x.every} minutes` : plural(x.every / 60, 'hour')}`].filter(Boolean).join(', ')} warn={!!x.error} />
            </li>
          )
        })}</ul>
      </details>

      {data.limits && <section id="limits" className="surface mt-3 scroll-mt-20 px-4 pt-4 pb-1 @2xl:px-5">
        <h2 className="text-base font-semibold tracking-tight">Free limits</h2>
        <p className="mt-0.5 max-w-prose text-[13px] text-soft">What your server and public link use of the free Oracle and Vercel plans. Only you see this.</p>
        <ul className="mt-4 grid gap-x-8 gap-y-5 pb-4 @2xl:grid-cols-2">
          {data.limits.meters.map((m) => <Meter key={m.id} label={m.label} share={m.used / m.limit} mark={m.stop} about={`${m.id === 'hits' ? `${m.used.toLocaleString('en')} of ${m.limit.toLocaleString('en')}` : `${gb(m.used)} of ${gb(m.limit)}`} ${m.month ? 'this month' : 'in the last 30 days'}`} />)}
          <Meter label="Server disk" share={data.limits.disk.share} about={`${gb(data.limits.disk.used)} of ${gb(data.limits.disk.total)}, shared with your other projects`} />
        </ul>
        <div className="border-t border-line"><Switch on={data.limits.guard} set={async (on) => { try { await call('settings', 'PUT', { guard: on }); toast(on ? 'On. It stops by itself near a limit.' : 'Off. Nothing stops by itself.') } catch (e) { oops(e) } await load() }} label="Stop by itself near a limit" hint="It stops at the mark on each bar, tells you, and starts again when the limit refills." /></div>
      </section>}

      <AccountSettings email={data.email} />
    </>
  )
}

const gb = (n: number) => (n >= 1e12 ? `${n / 1e12} TB` : `${(n / 1e9).toLocaleString('en', { maximumFractionDigits: n < 1e10 ? 2 : 0 })} GB`)

function Meter({ label, share, mark, about }: { label: string; share: number; mark?: number; about: string }) {
  const part = Math.min(1, share), high = share >= (mark ?? 0.9) - 0.2, text = share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`
  return (
    <li>
      <p className="flex items-baseline justify-between gap-3"><span className="font-medium">{label}</span><span className={`text-[13px] font-semibold tabular-nums ${high ? 'text-wait' : ''}`}>{text}</span></p>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className="relative mt-1.5 h-2 rounded-full bg-line">
        <span className={`block h-full min-w-2 rounded-full ${high ? 'bg-wait' : 'bg-cta'}`} style={{ width: `${part * 100}%` }} />
        {mark && <span className="absolute -inset-y-1 w-0.5 rounded bg-soft" style={{ left: `${mark * 100}%` }} aria-hidden />}
      </div>
      <p className="mt-1.5 text-xs text-soft">{about}</p>
    </li>
  )
}

function Switch({ on, set, label, hint, disabled, warn }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; warn?: boolean }) {
  return (
    <label className="flex min-h-13 items-center justify-between gap-4 py-2.5"><span className="min-w-0 font-medium">{label}{hint && <span className={`block max-w-prose text-[13px] font-normal ${warn ? 'text-wait' : 'text-soft'}`}>{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} /></label>
  )
}
