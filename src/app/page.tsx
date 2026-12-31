'use client'
import { ArrowUpRight, Check, ChevronDown, MapPinCheck, MapPinOff, Plus, RefreshCw, SearchX, Send, X, Zap } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Match } from '@/lib/search'
import type { Level, Search } from '@/lib/types'
import { sourceLabel } from '@/lib/source-label'
import { ago, call, openJob, plural, shortPlace, since, useApi } from './api'
import { useStatus, type Status } from './nav'
import { Empty, Heading, Loading, oops, Strip, toast } from './ui'

type Role = { id: string; label: string; query: string }
type Window = { within: number; count: number; ready: number }
type Results = { search: Search; jobs: Match[]; windows: Window[]; roles: Role[] }
type Queued = { added: number; already: number; companyLimit: number; byHand?: number; undoMs: number }

const WINDOW: Record<number, string> = { 15: '15 min', 60: '1 hour', 360: '6 hours', 1440: '24 hours', 4320: '3 days', 10080: '7 days', 0: 'Any time' }
const PERIOD: Record<number, string> = { 15: 'the last 15 minutes', 60: 'the last hour', 360: 'the last 6 hours', 1440: 'the last 24 hours', 4320: 'the last 3 days', 10080: 'the last 7 days', 0: 'any time' }
const LEVELS: [Level, string][] = [['intern', 'Internships'], ['junior', 'Junior'], ['mid', 'Level not stated'], ['senior', 'Senior and lead']]
type Tab = 'ready' | 'yourself'

export default function Jobs() {
  const { data, error, load, setData } = useApi<Results>('search', 300_000)
  const { data: status, load: lookAgain } = useStatus()
  const me = useApi<{ profile: { country: string } }>('profile').data
  const [open, setOpen] = useState<'' | 'roles' | 'level' | 'place'>('')
  const [off, setOff] = useState<Set<number>>(new Set())
  const [tab, setTab] = useState<Tab>('ready')
  const [sending, setSending] = useState<(Queued & { ids: number[] }) | null>(null)
  const [busy, setBusy] = useState(false)
  const reading = status?.reading

  // show new jobs as soon as a round of reading ends
  useEffect(() => { if (reading === false) void load() }, [reading, load])

  const ready = useMemo(() => data?.jobs.filter((j) => j.ats) || [], [data])
  const yourself = useMemo(() => data?.jobs.filter((j) => !j.ats) || [], [data])
  const unsent = ready.filter((j) => !j.status && !j.limited)
  const chosen = unsent.filter((j) => !off.has(j.id))

  if (!data) return <Loading title="Jobs" error={error} />
  const s = data.search

  async function change(patch: Partial<Search>) {
    setData((d) => d && { ...d, search: { ...d.search, ...patch } })
    try { setData(await call<Results>('search', 'POST', patch)) } catch (e) { oops(e) }
  }
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

  async function apply() {
    setBusy(true)
    try {
      // kept for Undo, because queued jobs leave the list right away
      const ids = chosen.map((j) => j.id)
      setSending({ ...await call<Queued>('apply', 'POST', { ids }), ids })
      await Promise.all([load(), lookAgain()])
    } catch (e) {
      toast(<>{(e as Error).message} <Link href="/profile" className="underline underline-offset-4">Open your profile</Link></>, true)
    } finally { setBusy(false) }
  }
  async function undo() {
    if (!sending) return
    try {
      const { removed } = await call<{ removed: number }>('applications', 'POST', { action: 'cancel', ids: sending.ids })
      const gone = sending.added - removed
      if (gone > 0) toast(`${plural(gone, 'job')} had already started. The rest were stopped.`, true)
      else toast('Stopped. Nothing was sent.')
      setSending(null)
      await load()
    } catch (e) { oops(e) }
  }

  const roleNames = [...data.roles.filter((r) => s.roles.includes(r.id)).map((r) => r.label), ...s.keywords]
  const country = me?.profile.country || ''
  const entry = !s.levels.includes('senior')
  const remotePlace = s.includeClosedRegions ? 'Remote worldwide' : `Remote open to people in ${country || 'my country'}`
  const placeLabel = s.remoteOnly ? remotePlace
    : s.onsiteCities.length ? `${remotePlace} + on-site in ${s.onsiteCities.join(', ')}`
      : s.includeClosedRegions ? 'Anywhere in the world' : `Open to people in ${country || 'my country'}`
  const flip = (name: typeof open) => setOpen(open === name ? '' : name)

  return (
    <>
      <Heading title="Jobs" about="Fresh roles, matched to your preferences." extra={<><span className="pill border border-line-strong bg-sheet text-fresh-deep">{data.jobs.length.toLocaleString('en')} {data.jobs.length === 1 ? 'match' : 'matches'}</span>{status && <Link href="/settings#auto" className={`pill ${status.auto ? 'bg-sent-wash text-sent' : 'border border-line-strong text-soft'}`}><Zap className="size-3" aria-hidden />Auto apply {status.auto ? 'on' : 'off'}</Link>}</>}>
        <button className="btn" disabled={reading} onClick={async () => { try { await call('refresh', 'POST'); await lookAgain(); toast('Looking for fresh jobs now.') } catch (e) { oops(e) } }}>
          <RefreshCw className={`size-4 ${reading ? 'animate-spin' : ''}`} aria-hidden />{reading ? 'Checking…' : 'Refresh jobs'}
        </button>
      </Heading>

      <div className="surface grid divide-y divide-line overflow-hidden @2xl:grid-cols-[1.1fr_0.85fr_1.2fr] @2xl:divide-x @2xl:divide-y-0" role="group" aria-label="Search filters">
        <Filter label="Job types" on={open === 'roles'} press={() => flip('roles')}>
          {roleNames.length ? (roleNames.length > 2 ? `${roleNames.slice(0, 2).join(', ')} and ${roleNames.length - 2} more` : roleNames.join(' and ')) : 'Pick job types'}
        </Filter>
        <Filter label="Level" on={open === 'level'} press={() => flip('level')}>
          {entry ? 'Starting out' : 'Any level'}{s.maxYears !== null && `, up to ${plural(s.maxYears, 'year')}`}
        </Filter>
        <Filter label="Where" on={open === 'place'} press={() => flip('place')}>
          {placeLabel}
        </Filter>
      </div>

      {open && (
        <div className="surface mt-2 p-4 sm:p-5">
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
                <span>Show jobs listed for other countries<span className="block text-[13px] text-soft">Keeps remote jobs from anywhere in the world in your results.</span></span></label>
              <label className="flex items-center gap-3"><input type="checkbox" checked={s.remoteOnly} onChange={(e) => change({ remoteOnly: e.target.checked })} />Only remote jobs</label>
              {!s.remoteOnly && <OnsiteCities value={s.onsiteCities} change={(onsiteCities) => change({ onsiteCities })} />}
              {!country && !s.includeClosedRegions && <p className="text-wait">Add your country in your <Link href="/profile" className="underline">profile</Link> so this works properly.</p>}
            </div>
          )}
        </div>
      )}

      <Freshness windows={data.windows} value={s.within} pick={(within) => change({ within })} />

      <section aria-label="Send applications" aria-live="polite" className={`mt-4 cherry rounded-[14px] px-4 py-4 @2xl:px-6 ${sending || chosen.length ? 'z-20 shadow-[0_0_0_8px_var(--color-paper)] [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-16' : ''}`}>
        {sending ? <Sending r={sending} undo={undo} /> : (
          <SendBar s={s} windows={data.windows} unsent={unsent.length} chosen={chosen.length} busy={busy} apply={apply} pick={(within) => change({ within })} />
        )}
      </section>

      <List country={country} data={data} tab={tab} setTab={setTab} ready={ready} yourself={yourself} unsent={unsent} off={off} setOff={setOff} status={status} load={load} />
    </>
  )
}

function Filter({ label, on, press, children }: { label: string; on: boolean; press: () => void; children: ReactNode }) {
  return (
    <button className={`flex min-h-12 min-w-0 items-center gap-3 press px-4 py-2.5 text-left @2xl:px-5 @2xl:py-3.5 ${on ? 'bg-fresh/5' : ''}`} aria-expanded={on} onClick={press}>
      <span className="flex min-w-0 grow items-baseline justify-between gap-4 @2xl:grid @2xl:justify-start @2xl:gap-0.5">
        <span className="shrink-0 text-xs text-soft">{label}</span>
        <span className="min-w-0 text-right text-[13px] font-semibold @2xl:text-left">{children}</span>
      </span>
      <span className="disc"><ChevronDown aria-hidden /></span>
    </button>
  )
}

function SendBar({ s, windows, unsent, chosen, busy, apply, pick }: { s: Search; windows: Window[]; unsent: number; chosen: number; busy: boolean; apply: () => void; pick: (n: number) => void }) {
  // the shortest longer time range that has jobs to send
  const wider = windows.find((w) => (w.within === 0 || w.within > s.within) && s.within !== 0 && w.ready > 0)
  let title: string, text: string, action: ReactNode = null
  if (chosen) {
    title = `${plural(chosen, 'job')} ready to apply`
    text = 'Your profile and resume will be used. You can undo right after starting.'
    action = <button className="btn btn-go" disabled={busy} onClick={apply}>Apply to {plural(chosen, 'job')}<span className="disc"><Send className="fly" aria-hidden /></span></button>
  } else if (unsent) {
    title = 'No jobs ticked'
    text = 'Tick the jobs you want to send in the list below.'
  } else {
    title = 'No jobs ready to apply yet'
    text = wider ? `${plural(wider.ready, 'job')} available in a wider date range.` : 'Try a wider date range or change your filters.'
    if (wider) action = <button className="btn btn-band" onClick={() => pick(wider.within)}>Show {WINDOW[wider.within]}</button>
  }
  return (
    <div className="grid items-center gap-x-4 @md:grid-cols-[minmax(0,1fr)_auto]">
      <p className="font-display text-lg leading-snug font-semibold @2xl:text-xl">{title}</p>
      <div className="order-last mt-3 grid empty:hidden @md:order-none @md:row-span-2 @md:mt-0">{action}</div>
      <p className="text-[13px] text-band-ink/80">{text}</p>
    </div>
  )
}

function Sending({ r, undo }: { r: Queued; undo: () => void }) {
  const [left, setLeft] = useState(Math.round(r.undoMs / 1000))
  useEffect(() => { const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(t) }, [])
  const extra = [
    r.byHand && `${plural(r.byHand, 'job')} need you because no supported company application page was found.`,
    r.companyLimit && `${plural(r.companyLimit, 'job')} left out because of your limit per company.`,
    r.already && `${plural(r.already, 'job')} already sent before.`,
  ].filter(Boolean).join(' ')
  if (!r.added) return <div><p className="font-display text-lg font-semibold">Nothing was added to the application queue.</p><p className="text-[13px] text-band-ink/80">{extra || 'These jobs may already be submitted or need you to apply on the company site.'}</p><Link href="/applications" className="mt-2 inline-block text-[13px] underline underline-offset-4">Review application status</Link></div>
  return (
    <div className="flex flex-col gap-3 @xl:flex-row @xl:items-center @xl:justify-between @xl:gap-6">
      <div>
        <p className="font-display text-lg font-semibold tabular-nums @2xl:text-xl">{left ? `Applying to ${plural(r.added, 'job')} in ${left} seconds.` : `Applying to ${plural(r.added, 'job')} now.`}</p>
        <p className="text-[13px] text-band-ink/80">{extra || 'Each one is marked as applied only when the site confirms it.'}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        {left > 0 && <button className="btn btn-go grow" onClick={undo}>Undo</button>}
        <Link href="/applications" className="btn btn-band grow">See progress</Link>
      </div>
    </div>
  )
}

function OnsiteCities({ value, change }: { value: string[]; change: (cities: string[]) => void }) {
  const [city, setCity] = useState('')
  return (
    <div className="grid gap-2">
      <span className="text-[13px] text-soft">Also include on-site or hybrid jobs in</span>
      <div className="flex flex-wrap gap-2">
        {value.map((name) => <button key={name} type="button" className="chip" onClick={() => change(value.filter((x) => x !== name))}>{name}<X className="size-3.5" aria-hidden /><span className="sr-only">Remove {name}</span></button>)}
      </div>
      <form className="flex max-w-md items-end gap-3" onSubmit={(e) => { e.preventDefault(); const name = city.trim(); if (name && !value.some((x) => x.toLowerCase() === name.toLowerCase())) change([...value, name]); setCity('') }}>
        <label className="min-w-0 grow text-[13px] text-soft">City<input className="line text-ink" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Lahore" /></label>
        <button className="btn" disabled={!city.trim()}><Plus className="size-4" aria-hidden />Add city</button>
      </form>
    </div>
  )
}

function Roles({ data, change, toggle }: { data: Results; change: (p: Partial<Search>) => void; toggle: <T>(l: T[], x: T) => T[] }) {
  const s = data.search, [word, setWord] = useState('')
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2">{data.roles.map((r) => <button key={r.id} className="chip" aria-pressed={s.roles.includes(r.id)} onClick={() => change({ roles: toggle(s.roles, r.id) })}>{r.label}</button>)}
        {s.keywords.map((k) => <button key={k} className="chip" aria-pressed onClick={() => change({ keywords: s.keywords.filter((x) => x !== k) })} aria-label={`Remove ${k}`}>{k}<X className="size-3.5" aria-hidden /></button>)}</div>
      <form className="flex max-w-md items-end gap-3" onSubmit={(e) => { e.preventDefault(); const w = word.trim(); if (w && !s.keywords.includes(w)) change({ keywords: [...s.keywords, w] }); setWord('') }}>
        <label className="min-w-0 grow text-[13px] text-soft">Any other word in the job title<input className="line text-ink" value={word} onChange={(e) => setWord(e.target.value)} placeholder="Shopify developer" /></label>
        <button className="btn" disabled={!word.trim()}><Plus className="size-4" aria-hidden />Add</button>
      </form>
    </div>
  )
}

function Freshness({ windows, value, pick }: { windows: Window[]; value: number; pick: (n: number) => void }) {
  return (
    <div className="mt-4 flex min-w-0 flex-col gap-x-3 gap-y-1.5 @2xl:flex-row @2xl:items-center">
      <span className="shrink-0 text-xs text-soft">Posted within</span>
      <Strip className="tabs" role="group" aria-label="Posted within">
        {windows.map((w) => <button key={w.within} type="button" className="tab" aria-pressed={w.within === value} onClick={() => pick(w.within)}>{WINDOW[w.within]}<span className="n">{w.count.toLocaleString('en')}</span></button>)}
      </Strip>
    </div>
  )
}

type ListProps = { country: string; data: Results; tab: Tab; setTab: (t: Tab) => void; ready: Match[]; yourself: Match[]; unsent: Match[]; off: Set<number>; setOff: (s: Set<number>) => void; status: Status | null; load: () => void }

function List({ country, data, tab, setTab, ready, yourself, unsent, off, setOff, status, load }: ListProps) {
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
  const linkedin = (within: number) => `https://www.linkedin.com/jobs/search/?${new URLSearchParams({ keywords: q, sortBy: 'DD', ...(within ? { f_TPR: `r${within * 60}` } : {}), f_WT: '2', ...(s.includeClosedRegions ? { location: 'Worldwide', geoId: '92000000' } : {}), ...(s.levels.includes('senior') ? {} : { f_E: '1,2' }) })}`
  const indeed = `https://www.indeed.com/jobs?${new URLSearchParams({ q: words[0] || '', l: 'Remote', sort: 'date', ...(s.within ? { fromage: String(Math.max(1, Math.ceil(s.within / 1440))) } : {}) })}`
  const all = unsent.every((j) => !off.has(j.id))
  const tabs: [Tab, string, number][] = [['ready', 'Ready to send', unsent.length], ['yourself', 'Apply yourself', yourself.filter((j) => !j.status).length]]

  const sites: [string, string][] = [['LinkedIn, last 15 min', linkedin(15)], ['LinkedIn', linkedin(s.within)], ['Indeed', indeed], ['Wellfound', 'https://wellfound.com/remote'], ['Remote.co', 'https://remote.co/remote-jobs/'], ['FlexJobs', 'https://www.flexjobs.com/remote-jobs']]

  return (
    <section className="mt-6">
      <div className="flex flex-wrap items-center justify-between">
        <Strip className="tabs" role="tablist" aria-label="Job application options">
          {tabs.map(([id, label, n]) => <button key={id} role="tab" className="tab" aria-selected={tab === id} onClick={() => { setTab(id); setShow(50) }}>{label}<span className="n">{n.toLocaleString('en')}</span></button>)}
        </Strip>
        {tab === 'ready' && unsent.length > 0 && <button className="btn-text -mr-2.5 -ml-3 sm:mx-0" onClick={() => setOff(all ? new Set(unsent.map((j) => j.id)) : new Set())}>{all ? 'Untick all' : 'Tick all'}</button>}
      </div>

      {tab === 'yourself' && (
        <div className="mt-3 flex min-w-0 flex-col gap-x-3 gap-y-1.5 @2xl:flex-row @2xl:items-center">
          <span className="shrink-0 text-xs text-soft">Search on</span>
          <div className="flex flex-wrap gap-1.5">{sites.map(([name, href]) => <a key={name} className="chip" href={href} target="_blank" rel="noreferrer">{name}<ArrowUpRight className="size-3.5 text-soft" aria-hidden /></a>)}</div>
        </div>
      )}
      {tab === 'yourself' && rows.length > 0 && <p className="mt-3 text-[13px] text-soft">Apply on the employer site, then mark the job as submitted.</p>}

      <div className="mt-3">
        {rows.length === 0 ? (
          <Empty icon={SearchX} title={!status?.jobs ? 'Jobs are being collected for the first time. This takes a minute or two.' : tab === 'ready' ? `No jobs the app can send from ${PERIOD[s.within]}.` : 'Nothing to apply to yourself here.'}
            about={!!status?.jobs && (tab === 'ready' ? 'Pick a longer time above, or add job types.' : 'Every job in this time range can be sent for you.')}>
            {tab === 'ready' && yourself.length > 0 && <button className="btn" onClick={() => setTab('yourself')}>See {plural(yourself.length, 'job')} to apply to yourself</button>}
          </Empty>
        ) : (
          <ul className="surface divide-y divide-line overflow-hidden">
            {rows.slice(0, show).map((j) => (
              <Row country={country} key={j.id} j={j} mode={tab} on={!off.has(j.id)} load={load} toggle={() => { const n = new Set(off); if (!n.delete(j.id)) n.add(j.id); setOff(n) }} />
            ))}
          </ul>
        )}
      </div>
      {rows.length > show && <div ref={end} className="py-6 text-center text-soft">Loading more...</div>}
    </section>
  )
}

const DONE: Record<string, [string, string]> = {
  queued: ['In the queue', 'bg-ink/6 text-soft'], running: ['Applying now', 'bg-info-wash text-info'], applied: ['Applied', 'bg-sent-wash text-sent'],
  needs_answers: ['Has questions', 'bg-wait-wash text-wait'], needs_you: ['Needs you', 'bg-wait-wash text-wait'], failed: ['Failed', 'bg-bad-wash text-bad'], skipped: ['Closed', 'bg-ink/6 text-soft'],
}

function Row({ j, country, mode, on, toggle, load }: { j: Match; country: string; mode: Tab; on: boolean; toggle: () => void; load: () => void }) {
  const [text, setText] = useState<string | null>(null)
  async function open() {
    try {
      const link = await openJob(j.id, j.outside)
      toast(link ? 'The job opened in a new tab. Apply there, then come back and mark it as applied.' : 'The job is opening in the app window. Press "Fill my details" there, check the form and send it.')
      load()
    } catch (e) { oops(e) }
  }
  async function applied() {
    try { await call('applications', 'POST', { action: 'applied', ids: [j.app_id] }); load() } catch (e) { oops(e) }
  }
  const facts = [j.location ? shortPlace(j.location) : 'Location not stated', j.salary, j.min_years !== null && `asks for ${plural(j.min_years, 'year')}`].filter(Boolean)
  const opened = mode === 'yourself' && j.status === 'needs_you'
  return (
    <li>
      <div className="row flex gap-2 px-4 py-3.5 @2xl:px-5">
        {mode === 'ready' && (
          <span className="-my-2.5 -ml-3 grid size-11 shrink-0 place-items-center @md:-my-1">
            {!j.status && !j.limited ? <label className="grid size-full place-items-center"><input type="checkbox" checked={on} onChange={toggle} aria-label={`Apply to ${j.title} at ${j.company}`} /></label> : j.status === 'applied' && <Check className="size-4 text-sent" aria-hidden />}
          </span>
        )}
        <div className="flex min-w-0 grow flex-wrap items-center gap-x-3 gap-y-1.5 @md:grid @md:grid-cols-[minmax(0,1fr)_auto] @md:gap-x-5 @4xl:grid-cols-[minmax(0,1fr)_11rem_9.5rem]">
          <div className="min-w-0 basis-full">
            <button className="group inline-flex max-w-full items-start gap-1 text-left text-[15px] leading-snug font-semibold" aria-expanded={text !== null}
              onClick={async () => setText(text !== null ? null : (await call<{ description: string }>(`jobs/${j.id}`).catch(() => ({ description: '' }))).description || 'No description was given. Open the job to read it.')}>
              <span className="min-w-0"><span className="title">{j.title}</span></span><ChevronDown className={`mt-1 size-3.5 shrink-0 text-soft transition-transform ${text !== null ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            <p className="mt-0.5 flex flex-wrap gap-x-3.5 text-[13px] text-soft"><span className="font-medium text-ink">{j.company}</span>{facts.map((f) => <span key={f as string}>{f}</span>)}</p>
            {country && j.region !== 'unclear' && <p className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${j.region === 'open' ? 'text-sent' : 'text-wait'}`}>{j.region === 'open' ? <><MapPinCheck className="size-3.5" aria-hidden />Open to {country}</> : <><MapPinOff className="size-3.5" aria-hidden />Listed for another country</>}</p>}
          </div>
          <p className="flex flex-wrap gap-x-3 text-xs text-soft @md:col-start-1 @4xl:col-start-2 @4xl:row-start-1 @4xl:grid @4xl:gap-0.5">
            <time dateTime={new Date(j.posted_at).toISOString()} title={new Date(j.posted_at).toLocaleString()}>Posted {ago(j.posted_at, !!j.date_only)}</time>
            <a href={j.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-fresh-deep">Source: {sourceLabel(j.source, j.publisher)}</a>
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[13px] ml-auto empty:hidden @md:col-start-2 @md:row-span-2 @md:row-start-1 @md:justify-end @4xl:col-start-3 @4xl:row-span-1">
            {mode === 'ready' && j.limited && !j.status && <span className="text-soft" title="Change the limit per company in Settings">Company limit reached</span>}
            {mode === 'yourself' && !j.status && <button className="btn" onClick={open}>{j.outside ? 'Open and fill it myself' : 'Open and fill'}</button>}
            {opened && <button className="btn" onClick={applied}>Mark as applied</button>}
            {j.status && !opened && <Link href={j.status === 'needs_answers' ? '/questions' : '/applications'} className={`pill ${DONE[j.status][1]}`}>{DONE[j.status][0]}</Link>}
          </div>
        </div>
      </div>
      {text !== null && <div className="max-h-96 overflow-y-auto border-t border-line bg-paper/60 px-4 py-4 text-[13px] whitespace-pre-line @2xl:px-5"><p className="max-w-prose">{text}</p></div>}
    </li>
  )
}
