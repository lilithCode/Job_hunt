'use client'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Match } from '@/lib/search'
import type { Level, Search } from '@/lib/types'
import { ago, call, openJob, plural, shortPlace, since, useApi } from './api'
import type { Status } from './nav'

type Role = { id: string; label: string; query: string }
type Window = { within: number; count: number; ready: number }
type Results = { search: Search; jobs: Match[]; windows: Window[]; roles: Role[] }
type Queued = { added: number; already: number; companyLimit: number; undoMs: number }

const WINDOW: Record<number, string> = { 15: '15 min', 60: '1 hour', 360: '6 hours', 1440: '24 hours', 4320: '3 days', 10080: '7 days', 0: 'Any time' }
const PERIOD: Record<number, string> = { 15: 'the last 15 minutes', 60: 'the last hour', 360: 'the last 6 hours', 1440: 'the last 24 hours', 4320: 'the last 3 days', 10080: 'the last 7 days', 0: 'any time' }
const LEVELS: [Level, string][] = [['intern', 'Internships'], ['junior', 'Junior'], ['mid', 'Level not stated'], ['senior', 'Senior and lead']]
const SITES: Record<string, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', wwr: 'We Work Remotely', remoteok: 'Remote OK', remotive: 'Remotive', himalayas: 'Himalayas', jobicy: 'Jobicy', arbeitnow: 'Arbeitnow', hn: 'Hacker News', jsearch: 'LinkedIn / Indeed' }

type Tab = 'ready' | 'yourself'

export default function Jobs() {
  const { data, error, load, setData } = useApi<Results>('search', 60_000)
  const status = useApi<Status>('status', 3000).data
  const me = useApi<{ profile: { country: string } }>('profile').data
  const [open, setOpen] = useState<'' | 'roles' | 'level' | 'place'>('')
  const [off, setOff] = useState<Set<number>>(new Set())
  const [tab, setTab] = useState<Tab>('ready')
  const [sending, setSending] = useState<Queued | null>(null)
  const [note, setNote] = useState<ReactNode>(null)
  const [busy, setBusy] = useState(false)
  const reading = status?.reading

  // show new jobs as soon as a round of reading ends
  useEffect(() => { if (reading === false) void load() }, [reading, load])

  const ready = useMemo(() => data?.jobs.filter((j) => j.ats) || [], [data])
  const yourself = useMemo(() => data?.jobs.filter((j) => !j.ats) || [], [data])
  const unsent = ready.filter((j) => !j.status && !j.limited)
  const chosen = unsent.filter((j) => !off.has(j.id))

  if (!data) return <p className="py-20 text-soft" role="status">{error || 'Loading jobs...'}</p>
  const s = data.search

  async function change(patch: Partial<Search>) {
    setData((d) => d && { ...d, search: { ...d.search, ...patch } })
    try { setData(await call<Results>('search', 'POST', patch)) } catch (e) { setNote((e as Error).message) }
  }
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

  async function apply() {
    setBusy(true)
    setNote(null)
    try {
      setSending(await call<Queued>('apply', 'POST', { ids: chosen.map((j) => j.id) }))
      await load()
    } catch (e) {
      setNote(<>{(e as Error).message} <Link href="/profile" className="underline underline-offset-4">Open your profile</Link></>)
    } finally { setBusy(false) }
  }
  async function undo() {
    await call('applications', 'POST', { action: 'cancel', ids: chosen.map((j) => j.id) })
    setSending(null)
    setNote('Stopped. Nothing was sent.')
    await load()
  }

  const roleNames = [...data.roles.filter((r) => s.roles.includes(r.id)).map((r) => r.label), ...s.keywords]
  const country = me?.profile.country || ''
  const entry = !s.levels.includes('senior')
  const flip = (name: typeof open) => setOpen(open === name ? '' : name)

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-9 sm:pt-12">
        <div>
          <h1 className="text-3xl font-semibold sm:text-[2.15rem]">Jobs</h1>
          <p className="mt-1 text-soft">Newest first. {reading ? 'Looking for new jobs now.' : status?.readAt ? `Job sites checked ${since(status.readAt)}.` : ''}</p>
        </div>
        <button className="btn" disabled={reading} onClick={async () => { await call('refresh', 'POST'); setNote('Looking for new jobs. They show up here in a minute or two.') }}>
          {reading ? 'Looking for new jobs...' : 'Look for new jobs'}
        </button>
      </header>

      <div className="mt-6 grid divide-y divide-line overflow-hidden rounded-xl border border-line bg-sheet sm:grid-cols-[1.2fr_1fr_1fr] sm:divide-x sm:divide-y-0" role="group" aria-label="What to look for">
        <Filter label="Job types" on={open === 'roles'} press={() => flip('roles')}>
          {roleNames.length ? (roleNames.length > 2 ? `${roleNames.slice(0, 2).join(', ')} and ${roleNames.length - 2} more` : roleNames.join(' and ')) : 'Pick job types'}
        </Filter>
        <Filter label="Level" on={open === 'level'} press={() => flip('level')}>
          {entry ? 'Starting out' : 'Any level'}{s.maxYears !== null && `, up to ${plural(s.maxYears, 'year')}`}
        </Filter>
        <Filter label="Where" on={open === 'place'} press={() => flip('place')}>
          {s.includeClosedRegions ? `${s.remoteOnly ? 'Remote, a' : 'A'}nywhere in the world` : `Open to people in ${country || 'my country'}${s.remoteOnly ? ', remote' : ''}`}
        </Filter>
      </div>

      {open && (
        <div className="mt-2 rounded-xl border border-line bg-sheet p-5">
          {open === 'roles' && <Roles data={data} change={change} toggle={toggle} />}
          {open === 'level' && (
            <div className="grid gap-5">
              <div className="flex flex-wrap gap-2">{LEVELS.map(([id, label]) => <button key={id} className="chip" aria-pressed={s.levels.includes(id)} onClick={() => change({ levels: toggle(s.levels, id) })}>{label}</button>)}</div>
              <label className="flex flex-wrap items-center gap-3">Hide jobs that ask for more than
                <select className="line w-36!" value={s.maxYears ?? ''} onChange={(e) => change({ maxYears: e.target.value === '' ? null : Number(e.target.value) })}>
                  {[0, 1, 2, 3, 4, 5, 8].map((n) => <option key={n} value={n}>{plural(n, 'year')}</option>)}<option value="">No limit</option>
                </select>
              </label>
            </div>
          )}
          {open === 'place' && (
            <div className="grid gap-4">
              <label className="flex items-start gap-3"><input type="checkbox" className="mt-0.5" checked={s.includeClosedRegions} onChange={(e) => change({ includeClosedRegions: e.target.checked })} />
                <span>Show jobs listed for other countries<span className="block text-sm text-soft">Like remote jobs in the US or Germany. Some of these companies only hire people who live there.</span></span></label>
              <label className="flex items-center gap-3"><input type="checkbox" checked={s.remoteOnly} onChange={(e) => change({ remoteOnly: e.target.checked })} />Only remote jobs</label>
              {!country && <p className="text-wait">Add your country in your <Link href="/profile" className="underline">profile</Link> so this works properly.</p>}
            </div>
          )}
        </div>
      )}

      <Freshness windows={data.windows} value={s.within} pick={(within) => change({ within })} />

      <section aria-label="Send applications" aria-live="polite" className="mt-6 rounded-xl bg-ink p-5 text-white sm:p-6">
        {sending ? <Sending r={sending} undo={undo} /> : (
          <SendBar s={s} windows={data.windows} unsent={unsent.length} chosen={chosen.length} busy={busy} apply={apply} pick={(within) => change({ within })} />
        )}
      </section>
      {note && <div role="status" className="mt-3 rounded-xl border border-line bg-sheet px-5 py-3">{note}</div>}

      <List data={data} tab={tab} setTab={setTab} ready={ready} yourself={yourself} unsent={unsent} off={off} setOff={setOff} status={status} say={setNote} load={load} />
    </>
  )
}

function Filter({ label, on, press, children }: { label: string; on: boolean; press: () => void; children: ReactNode }) {
  return (
    <button className="filter" aria-expanded={on} onClick={press}>
      <span className="text-sm text-soft">{label}</span>
      <span className="flex items-center justify-between gap-3 font-semibold">
        <span className="min-w-0 truncate">{children}</span>
        <svg viewBox="0 0 16 16" className={`size-4 flex-none text-soft transition-transform ${on ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m4 6 4 4 4-4" /></svg>
      </span>
    </button>
  )
}

function SendBar({ s, windows, unsent, chosen, busy, apply, pick }: { s: Search; windows: Window[]; unsent: number; chosen: number; busy: boolean; apply: () => void; pick: (n: number) => void }) {
  // the shortest longer time range that has jobs to send
  const wider = windows.find((w) => (w.within === 0 || w.within > s.within) && s.within !== 0 && w.ready > 0)
  let title: string, text: string, action: ReactNode = null
  if (chosen) {
    title = `${plural(chosen, 'job')} ready to send`
    text = `${s.within ? `Posted in ${PERIOD[s.within]}. ` : ''}Your resume and profile go to each one, and you get 10 seconds to undo.`
    action = <button className="btn btn-main min-h-13! px-7! text-lg" disabled={busy} onClick={apply}>Apply to {plural(chosen, 'job')}</button>
  } else if (unsent) {
    title = 'No jobs ticked'
    text = 'Tick the jobs you want to send in the list below.'
  } else {
    title = `Nothing ready to send from ${PERIOD[s.within]}`
    text = wider ? `${PERIOD[wider.within][0].toUpperCase()}${PERIOD[wider.within].slice(1)} ${wider.within ? 'have' : 'has'} ${plural(wider.ready, 'job')} ready to send.` : 'Add more job types or levels to find jobs the app can send.'
    if (wider) action = <button className="btn border-white! bg-white! text-ink" onClick={() => pick(wider.within)}>{wider.within ? `Show ${PERIOD[wider.within]}` : 'Show every date'}</button>
  }
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-xl">
        <p className="font-display text-xl font-semibold sm:text-[1.4rem]">{title}</p>
        <p className="mt-1 text-white/75">{text}</p>
      </div>
      {action}
    </div>
  )
}

function Sending({ r, undo }: { r: Queued; undo: () => void }) {
  const [left, setLeft] = useState(Math.round(r.undoMs / 1000))
  useEffect(() => { const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(t) }, [])
  const extra = [r.companyLimit && `${plural(r.companyLimit, 'job')} left out because of your limit per company.`, r.already && `${plural(r.already, 'job')} already sent before.`].filter(Boolean).join(' ')
  if (!r.added) return <p>Nothing was added. {extra || 'You already applied to these.'}</p>
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-display text-xl font-semibold sm:text-[1.4rem]">{left ? `Applying to ${plural(r.added, 'job')} in ${left} seconds.` : `Applying to ${plural(r.added, 'job')} now.`}</p>
        <p className="mt-1 text-white/75">{extra || 'Each one is marked as applied only when the site confirms it.'}</p>
      </div>
      <div className="flex gap-2">
        {left > 0 && <button className="btn border-white/30! bg-white/10! text-white" onClick={undo}>Undo</button>}
        <Link href="/applications" className="btn text-ink">See progress</Link>
      </div>
    </div>
  )
}

function Roles({ data, change, toggle }: { data: Results; change: (p: Partial<Search>) => void; toggle: <T>(l: T[], x: T) => T[] }) {
  const s = data.search, [word, setWord] = useState('')
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2">{data.roles.map((r) => <button key={r.id} className="chip" aria-pressed={s.roles.includes(r.id)} onClick={() => change({ roles: toggle(s.roles, r.id) })}>{r.label}</button>)}
        {s.keywords.map((k) => <button key={k} className="chip" aria-pressed onClick={() => change({ keywords: s.keywords.filter((x) => x !== k) })} aria-label={`Remove ${k}`}>{k} <span aria-hidden>×</span></button>)}</div>
      <form className="flex max-w-md items-end gap-3" onSubmit={(e) => { e.preventDefault(); const w = word.trim(); if (w && !s.keywords.includes(w)) change({ keywords: [...s.keywords, w] }); setWord('') }}>
        <label className="grow text-sm text-soft">Any other word in the job title<input className="line text-base text-ink" value={word} onChange={(e) => setWord(e.target.value)} placeholder="Shopify developer" /></label>
        <button className="btn">Add</button>
      </form>
    </div>
  )
}

// newest on the left in full colour, fading as the jobs get older
function Freshness({ windows, value, pick }: { windows: Window[]; value: number; pick: (n: number) => void }) {
  return (
    <fieldset className="mt-8">
      <legend className="mb-3 font-semibold">Posted in the last</legend>
      <div className="grid grid-cols-4 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-7">
        {windows.map((w, i) => {
          const on = w.within === value, ink = 100 - i * 13
          return (
            <label key={w.within} className={`relative grid min-h-24 content-between gap-1 bg-sheet p-3 last:col-span-2 sm:last:col-span-1 has-focus-visible:z-10 has-focus-visible:outline-3 has-focus-visible:-outline-offset-3 has-focus-visible:outline-fresh ${on ? 'shadow-[inset_0_0_0_2px_var(--color-ink)]' : 'hover:bg-paper'}`}>
              <input type="radio" name="within" className="absolute opacity-0" checked={on} onChange={() => pick(w.within)} />
              <span className={`text-sm whitespace-nowrap ${on ? 'font-semibold' : 'text-soft'}`}>{WINDOW[w.within]}</span>
              <span className="font-display text-[1.7rem] leading-none font-bold tabular-nums" style={{ color: w.count ? `color-mix(in oklab, var(--color-fresh) ${ink}%, var(--color-soft))` : 'var(--color-soft)' }}>{w.count.toLocaleString('en')}<span className="sr-only"> jobs, </span></span>
              <span className={`text-[0.8rem] whitespace-nowrap ${w.ready ? 'font-medium text-sent' : 'text-soft'}`}>{w.ready ? `${w.ready.toLocaleString('en')} ready` : 'none ready'}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

type ListProps = { data: Results; tab: Tab; setTab: (t: Tab) => void; ready: Match[]; yourself: Match[]; unsent: Match[]; off: Set<number>; setOff: (s: Set<number>) => void; status: Status | null; say: (n: ReactNode) => void; load: () => void }

function List({ data, tab, setTab, ready, yourself, unsent, off, setOff, status, say, load }: ListProps) {
  const [show, setShow] = useState(50)
  const end = useRef<HTMLDivElement>(null)
  const s = data.search
  useEffect(() => {
    const el = end.current
    if (!el) return
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) setShow((n) => n + 50) }, { rootMargin: '600px' })
    o.observe(el)
    return () => o.disconnect()
  })
  const rows = tab === 'ready' ? ready : yourself
  const words = [...data.roles.filter((r) => s.roles.includes(r.id)).map((r) => r.query), ...s.keywords]
  const q = words.map((w) => `"${w}"`).join(' OR ')
  const linkedin = `https://www.linkedin.com/jobs/search/?${new URLSearchParams({ keywords: q, sortBy: 'DD', ...(s.within ? { f_TPR: `r${s.within * 60}` } : {}), f_WT: '2', ...(s.includeClosedRegions ? { location: 'Worldwide', geoId: '92000000' } : {}), ...(s.levels.includes('senior') ? {} : { f_E: '1,2' }) })}`
  const indeed = `https://www.indeed.com/jobs?${new URLSearchParams({ q: words[0] || '', l: 'Remote', sort: 'date', ...(s.within ? { fromage: String(Math.max(1, Math.ceil(s.within / 1440))) } : {}) })}`
  const all = unsent.every((j) => !off.has(j.id))
  const tabs: [Tab, string, number][] = [['ready', 'Ready to send', unsent.length], ['yourself', 'Apply yourself', yourself.filter((j) => !j.status).length]]

  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 border-b border-line">
        <div role="tablist" aria-label="Jobs" className="flex gap-6">
          {tabs.map(([id, label, n]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setShow(50) }}
              className={`-mb-px flex min-h-12 items-center gap-2 border-b-2 font-semibold ${tab === id ? 'border-fresh text-ink' : 'border-transparent text-soft hover:text-ink'}`}>
              {label}<span className={`rounded-full px-2 text-sm tabular-nums ${tab === id ? 'bg-ink text-white' : 'bg-line/70 text-soft'}`}>{n.toLocaleString('en')}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center pb-1 text-sm">
          {tab === 'ready' && unsent.length > 0 && <button className="btn-text" onClick={() => setOff(all ? new Set(unsent.map((j) => j.id)) : new Set())}>{all ? 'Untick all' : 'Tick all'}</button>}
          {tab === 'yourself' && <>
            <a className="btn-text flex items-center" href={linkedin} target="_blank" rel="noreferrer">Search LinkedIn</a>
            <a className="btn-text flex items-center" href={indeed} target="_blank" rel="noreferrer">Search Indeed</a>
          </>}
        </div>
      </div>

      {tab === 'yourself' && rows.length > 0 && <p className="mt-4 max-w-2xl text-soft">These job sites don't let the app apply for you. Open a job, apply there, then mark it as applied here.</p>}

      {rows.length === 0 && (
        <div className="mt-4 rounded-xl border border-line bg-sheet p-6">
          <p className="font-medium">{!status?.jobs ? 'Jobs are being collected for the first time. This takes a minute or two.'
            : tab === 'ready' ? `No jobs the app can send from ${PERIOD[s.within]}.` : 'Nothing to apply to yourself here.'}</p>
          {!!status?.jobs && <p className="mt-1 text-soft">{tab === 'ready' ? 'Pick a longer time above, or add job types.' : 'Every job in this time range can be sent for you.'}</p>}
          {tab === 'ready' && yourself.length > 0 && <button className="btn btn-sm mt-4" onClick={() => setTab('yourself')}>See {plural(yourself.length, 'job')} to apply to yourself</button>}
        </div>
      )}
      <ul className="mt-4 overflow-hidden rounded-xl border border-line bg-sheet empty:hidden">
        {rows.slice(0, show).map((j) => (
          <Row key={j.id} j={j} mode={tab} on={!off.has(j.id)} say={say} load={load} toggle={() => { const n = new Set(off); if (!n.delete(j.id)) n.add(j.id); setOff(n) }} />
        ))}
      </ul>
      {rows.length > show && <div ref={end} className="py-6 text-center text-soft">Loading more...</div>}
    </section>
  )
}

const DONE: Record<string, [string, string]> = {
  queued: ['In the queue', 'text-soft'], running: ['Applying now', 'text-fresh-deep'], applied: ['Applied', 'text-sent'],
  needs_answers: ['Has questions', 'text-wait'], needs_you: ['Needs you', 'text-wait'], failed: ['Failed', 'text-wait'], skipped: ['Closed', 'text-soft'],
}

function Row({ j, mode, on, toggle, say, load }: { j: Match; mode: Tab; on: boolean; toggle: () => void; say: (n: ReactNode) => void; load: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const hours = (Date.now() - j.posted_at) / 3_600_000
  const ink = Math.max(0, Math.round(100 - Math.log2(1 + hours) * 13))
  const age = ago(j.posted_at, !!j.date_only)
  async function open() {
    try {
      const link = await openJob(j.id, j.outside)
      say(link ? 'The job opened in a new tab. Apply there, then come back and mark it as applied.' : 'The job is opening in the app window. Press "Fill my details" there, check the form and send it.')
      load()
    } catch (e) { say((e as Error).message) }
  }
  async function applied() {
    try { await call('applications', 'POST', { action: 'applied', ids: [j.app_id] }); load() } catch (e) { say((e as Error).message) }
  }
  const facts = [j.location ? shortPlace(j.location) : 'Location not stated', j.salary, j.min_years !== null && `asks for ${plural(j.min_years, 'year')}`].filter(Boolean)
  const site = j.publisher || SITES[j.source] || j.source
  const color = { color: `color-mix(in oklab, var(--color-fresh) ${ink}%, var(--color-soft))` }
  return (
    <li className="border-b border-line last:border-0">
      <div className={`grid items-start gap-x-3 gap-y-3 px-4 py-4 sm:px-5 ${mode === 'ready' ? 'grid-cols-[1.5rem_1fr] sm:grid-cols-[1.5rem_4rem_1fr_auto]' : 'grid-cols-1 sm:grid-cols-[4rem_1fr_auto]'}`}>
        {mode === 'ready' && <span className="flex size-6 items-center justify-center">{!j.status && !j.limited && <input type="checkbox" checked={on} onChange={toggle} aria-label={`Apply to ${j.title} at ${j.company}`} />}</span>}
        <time dateTime={new Date(j.posted_at).toISOString()} title={new Date(j.posted_at).toLocaleString()} className="hidden pt-px font-display font-bold tabular-nums sm:block" style={color}>{age}</time>
        <div className="min-w-0">
          <button className="text-left font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline" aria-expanded={text !== null}
            onClick={async () => setText(text !== null ? null : (await call<{ description: string }>(`jobs/${j.id}`).catch(() => ({ description: '' }))).description || 'No description was given. Open the job to read it.')}>{j.title}</button>
          <p className="text-soft [overflow-wrap:anywhere]"><span className="font-semibold sm:hidden" style={color}>{age} </span><span className="text-ink">{j.company}</span>, {facts.join(', ')}</p>
        </div>
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 text-sm sm:justify-end ${mode === 'ready' ? 'col-start-2 sm:col-start-4' : ''}`}>
          <a href={j.url} target="_blank" rel="noreferrer" className="py-1 text-soft underline decoration-line underline-offset-4 hover:text-ink">{site}</a>
          {mode === 'ready' && j.limited && !j.status && <span className="text-soft" title="Change the limit per company in Settings">Company limit reached</span>}
          {mode === 'yourself' && !j.status && <button className="btn btn-sm" onClick={open}>{j.outside ? 'Open' : 'Open and fill'}</button>}
          {mode === 'yourself' && j.status === 'needs_you' && <>
            <span className="text-soft">Opened</span>
            <button className="btn btn-sm" onClick={applied}>Mark as applied</button>
          </>}
          {j.status && !(mode === 'yourself' && j.status === 'needs_you') && <Link href={j.status === 'needs_answers' ? '/questions' : '/applications'} className={`font-semibold ${DONE[j.status][1]}`}>{DONE[j.status][0]}</Link>}
        </div>
      </div>
      {text !== null && <div className="max-h-96 overflow-y-auto border-t border-line px-5 py-4 whitespace-pre-line [overflow-wrap:anywhere] sm:pl-[8.6rem]"><p className="max-w-prose">{text}</p></div>}
    </li>
  )
}
