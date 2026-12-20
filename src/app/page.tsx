'use client'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Match } from '@/lib/search'
import type { Level, Search } from '@/lib/types'
import { ago, call, openJob, plural, shortPlace, useApi } from './api'
import type { Status } from './nav'

type Role = { id: string; label: string; query: string }
type Results = { search: Search; jobs: Match[]; windows: { within: number; count: number }[]; roles: Role[] }
type Queued = { added: number; already: number; companyLimit: number; undoMs: number }

const WINDOW: Record<number, string> = { 15: '15 min', 60: '1 hour', 360: '6 hours', 1440: '24 hours', 4320: '3 days', 10080: '7 days', 0: 'Any time' }
const LEVELS: [Level, string][] = [['intern', 'Internships'], ['junior', 'Junior'], ['mid', 'Level not stated'], ['senior', 'Senior and lead']]
const SITES: Record<string, string> = { greenhouse: 'Company site', lever: 'Company site', ashby: 'Company site', workable: 'Company site', wwr: 'We Work Remotely', remoteok: 'Remote OK', remotive: 'Remotive', himalayas: 'Himalayas', jobicy: 'Jobicy', arbeitnow: 'Arbeitnow', hn: 'Hacker News', jsearch: 'LinkedIn / Indeed' }

const listed = (names: string[], join = 'or') => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${join} ${names.at(-1)}`)

export default function Jobs() {
  const { data, error, load, setData } = useApi<Results>('search', 60_000)
  const status = useApi<Status>('status', 3000).data
  const me = useApi<{ profile: { country: string } }>('profile').data
  const [open, setOpen] = useState<'' | 'roles' | 'level' | 'place'>('')
  const [off, setOff] = useState<Set<number>>(new Set())
  const [note, setNote] = useState<ReactNode>(null)
  const [busy, setBusy] = useState(false)
  const reading = status?.reading

  // show new jobs as soon as a round of reading ends
  useEffect(() => { if (reading === false) void load() }, [reading, load])

  const fresh = useMemo(() => data?.jobs.filter((j) => !j.status) || [], [data])
  const auto = fresh.filter((j) => !j.hand), byHand = fresh.length - auto.length
  const chosen = auto.filter((j) => !off.has(j.id)), fromSites = chosen.filter((j) => !j.ats).length

  if (!data) return <p className="py-20 text-soft" role="status">{error || 'Loading jobs...'}</p>
  const s = data.search

  async function change(patch: Partial<Search>) {
    setData((d) => d && { ...d, search: { ...d.search, ...patch } })
    try { setData(await call<Results>('search', 'POST', patch)) } catch (e) { setNote((e as Error).message) }
  }
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

  async function apply() {
    setBusy(true)
    try {
      const ids = chosen.map((j) => j.id)
      const r = await call<Queued>('apply', 'POST', { ids })
      const extra = [r.companyLimit && `${plural(r.companyLimit, 'job')} left out because of your limit per company`].filter(Boolean)
      setNote(<Sending r={r} extra={extra.join('')} undo={async () => { await call('applications', 'POST', { action: 'cancel', ids }); setNote('Stopped. Nothing was sent.'); await load() }} />)
      await load()
    } catch (e) {
      setNote(<>{(e as Error).message} <Link href="/profile" className="underline underline-offset-4">Open profile</Link></>)
    } finally { setBusy(false) }
  }

  const roleNames = [...data.roles.filter((r) => s.roles.includes(r.id)).map((r) => r.label), ...s.keywords]
  const country = me?.profile.country || ''
  const entry = !s.levels.includes('senior')

  return (
    <>
      <section className="pt-10 sm:pt-14">
        <h1 className="max-w-[22em] text-[1.75rem] leading-[1.45] font-semibold sm:text-4xl sm:leading-[1.4]">
          Find{' '}
          <Blank on={open === 'roles'} press={() => setOpen(open === 'roles' ? '' : 'roles')}>{roleNames.length > 4 ? `${roleNames.slice(0, 3).join(', ')} and ${roleNames.length - 3} more` : listed(roleNames) || 'pick a job type'}</Blank>{' '}
          jobs for{' '}
          <Blank on={open === 'level'} press={() => setOpen(open === 'level' ? '' : 'level')}>{entry ? 'someone starting out' : 'any level'}{s.maxYears !== null && `, up to ${plural(s.maxYears, 'year')}`}</Blank>{' '}
          that{' '}
          <Blank on={open === 'place'} press={() => setOpen(open === 'place' ? '' : 'place')}>{s.includeClosedRegions ? `are ${s.remoteOnly ? 'remote, ' : ''}anywhere in the world` : `accept people in ${country || 'my country'}${s.remoteOnly ? ' and are remote' : ''}`}</Blank>
        </h1>

        {open && (
          <div className="mt-6 rounded-xl bg-sheet p-5">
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

        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
          <button className="btn btn-main min-h-14! px-7! text-lg" disabled={!chosen.length || busy} onClick={apply}>
            {chosen.length ? `Apply to ${plural(chosen.length, 'job')}` : 'No jobs to apply to'}
          </button>
          <p className="max-w-md text-soft">
            {fromSites ? `${plural(fromSites, 'job')} ${fromSites === 1 ? 'is' : 'are'} from job sites. The app sends ${fromSites === 1 ? 'it' : 'them'} through the company's own page when it can find ${fromSites === 1 ? 'it' : 'them'}. The rest wait for you in Applications.`
              : chosen.length ? 'Your resume and details go to every ticked job.' : 'Choose a longer time or more job types to see more.'}
            {byHand > 0 && ` ${plural(byHand, 'LinkedIn or Indeed job')} can only be opened.`}
          </p>
        </div>
        <label className="mt-4 flex w-fit items-center gap-3 text-soft"><input type="checkbox" checked={s.autoOnly} onChange={(e) => change({ autoOnly: e.target.checked })} />Only show jobs the app can send by itself</label>
        {note && <div role="status" className="mt-5 rounded-xl bg-ink px-5 py-4 text-white">{note}</div>}
      </section>

      <List data={data} off={off} setOff={setOff} auto={auto} status={status} say={setNote} load={load} />
    </>
  )
}

// a real button can't wrap onto the next line, so this is text that acts like one
const Blank = ({ on, press, children }: { on: boolean; press: () => void; children: ReactNode }) => (
  <span role="button" tabIndex={0} className="blank" aria-expanded={on} onClick={press} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press() } }}>{children}</span>
)

function Sending({ r, extra, undo }: { r: Queued; extra: string; undo: () => void }) {
  const [left, setLeft] = useState(Math.round(r.undoMs / 1000))
  useEffect(() => { const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(t) }, [])
  if (!r.added) return <p>Nothing was added. {extra || 'You already applied to these.'}</p>
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p>{left ? `Applying to ${plural(r.added, 'job')} in ${left} seconds.` : `Applying to ${plural(r.added, 'job')} now.`}{extra && ` ${extra}.`}</p>
      <div className="flex gap-2">
        {left > 0 && <button className="btn border-transparent! bg-white/15! text-white" onClick={undo}>Undo</button>}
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
function Freshness({ windows, value, pick }: { windows: Results['windows']; value: number; pick: (n: number) => void }) {
  return (
    <fieldset className="mt-9">
      <legend className="mb-3 text-soft">Posted in the last</legend>
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
        {windows.map((w, i) => {
          const on = w.within === value, ink = 100 - i * 13
          return (
            <label key={w.within} className={`relative grid min-h-20 content-between rounded-lg border-2 p-2 sm:p-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-fresh ${on ? 'border-ink bg-sheet' : 'border-transparent bg-sheet/60 hover:bg-sheet'}`}>
              <input type="radio" name="within" className="absolute opacity-0" checked={on} onChange={() => pick(w.within)} />
              <span className="font-display text-2xl leading-none font-bold tabular-nums" style={{ color: w.count ? `color-mix(in oklab, var(--color-fresh) ${ink}%, var(--color-soft))` : 'var(--color-soft)' }}>{w.count.toLocaleString('en')}<span className="sr-only"> jobs, </span></span>
              <span className={`text-[0.8rem] whitespace-nowrap sm:text-sm ${on ? 'font-semibold' : 'text-soft'}`}>{WINDOW[w.within]}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function List({ data, off, setOff, auto, status, say, load }: { data: Results; off: Set<number>; setOff: (s: Set<number>) => void; auto: Match[]; status: Status | null; say: (n: ReactNode) => void; load: () => void }) {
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
  const words = [...data.roles.filter((r) => s.roles.includes(r.id)).map((r) => r.query), ...s.keywords]
  const q = words.map((w) => `"${w}"`).join(' OR ')
  const linkedin = `https://www.linkedin.com/jobs/search/?${new URLSearchParams({ keywords: q, sortBy: 'DD', ...(s.within ? { f_TPR: `r${s.within * 60}` } : {}), f_WT: '2', ...(s.includeClosedRegions ? { location: 'Worldwide', geoId: '92000000' } : {}), ...(s.levels.includes('senior') ? {} : { f_E: '1,2' }) })}`
  const indeed = `https://www.indeed.com/jobs?${new URLSearchParams({ q: words[0] || '', l: 'Remote', sort: 'date', ...(s.within ? { fromage: String(Math.max(1, Math.ceil(s.within / 1440))) } : {}) })}`
  const all = auto.every((j) => !off.has(j.id))
  return (
    <section className="mt-12">
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1">
        <h2 className="mr-auto text-xl font-semibold">{plural(data.jobs.length, 'match', 'matches')}</h2>
        {auto.length > 0 && <button className="btn-text" onClick={() => setOff(all ? new Set(auto.map((j) => j.id)) : new Set())}>{all ? 'Untick all' : 'Tick all'}</button>}
        <button className="btn-text" disabled={status?.reading} onClick={async () => { await call('refresh', 'POST'); say('Reading the job sites now. New jobs show up here when it finishes, usually in a minute or two.') }}>{status?.reading ? 'Looking for new jobs...' : 'Look for new jobs'}</button>
        <a className="btn-text flex items-center" href={linkedin} target="_blank" rel="noreferrer">Search LinkedIn</a>
        <a className="btn-text flex items-center" href={indeed} target="_blank" rel="noreferrer">Search Indeed</a>
      </div>
      {data.jobs.length === 0 && (
        <div className="rounded-xl bg-sheet p-6">
          <p className="font-medium">{status?.jobs ? `None of the ${status.jobs.toLocaleString('en')} saved jobs match this yet.` : 'Jobs are being collected for the first time. This takes a minute or two.'}</p>
          {!!status?.jobs && <p className="mt-1 text-soft">Pick a longer time above, or click the underlined words to add job types.</p>}
        </div>
      )}
      <ul className="overflow-hidden rounded-xl bg-sheet empty:hidden">
        {data.jobs.slice(0, show).map((j) => (
          <Row key={j.id} j={j} on={!off.has(j.id)} say={say} load={load} toggle={() => { const n = new Set(off); if (!n.delete(j.id)) n.add(j.id); setOff(n) }} />
        ))}
      </ul>
      {data.jobs.length > show && <div ref={end} className="py-6 text-center text-soft">Loading more...</div>}
    </section>
  )
}

const DONE: Record<string, [string, string]> = {
  queued: ['In the queue', 'text-soft'], running: ['Applying now', 'text-fresh-deep'], applied: ['Applied', 'text-sent'],
  needs_answers: ['Has questions', 'text-wait'], needs_you: ['Needs you', 'text-wait'], failed: ['Failed', 'text-wait'], skipped: ['Closed', 'text-soft'],
}

function Row({ j, on, toggle, say, load }: { j: Match; on: boolean; toggle: () => void; say: (n: ReactNode) => void; load: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const hours = (Date.now() - j.posted_at) / 3_600_000
  const ink = Math.max(0, Math.round(100 - Math.log2(1 + hours) * 13))
  async function open() {
    try {
      const link = await openJob(j.id, j.outside)
      say(link ? 'The job opened in a new tab. Apply there, then mark it as applied in Applications.' : 'Opening the job in its own window. Use the "Fill my details" button there.')
      load()
    } catch (e) { say((e as Error).message) }
  }
  const facts = [j.location ? shortPlace(j.location) : 'Location not stated', j.salary, j.min_years !== null && `Asks for ${plural(j.min_years, 'year')}`].filter(Boolean)
  return (
    <li className="border-b border-line last:border-0">
      <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2 px-3 py-4 sm:grid-cols-[auto_4.5rem_1fr_auto] sm:px-5">
        <span className="flex size-6 items-center justify-center">{!j.hand && !j.status ? <input type="checkbox" checked={on} onChange={toggle} aria-label={`Apply to ${j.title} at ${j.company}`} /> : null}</span>
        <time dateTime={new Date(j.posted_at).toISOString()} title={new Date(j.posted_at).toLocaleString()} className="hidden font-display font-bold tabular-nums sm:block" style={{ color: `color-mix(in oklab, var(--color-fresh) ${ink}%, var(--color-soft))` }}>{ago(j.posted_at, !!j.date_only)}</time>
        <div className="min-w-0">
          <button className="text-left font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline" aria-expanded={text !== null}
            onClick={async () => setText(text !== null ? null : (await call<{ description: string }>(`jobs/${j.id}`).catch(() => ({ description: '' }))).description || 'No description was given. Open the job to read it.')}>{j.title}</button>
          <p className="text-soft [overflow-wrap:anywhere]"><span className="font-semibold sm:hidden" style={{ color: `color-mix(in oklab, var(--color-fresh) ${ink}%, var(--color-soft))` }}>{ago(j.posted_at, !!j.date_only)} </span><span className="text-ink">{j.company}</span>, {facts.join(', ')}</p>
        </div>
        <div className="col-start-2 flex flex-wrap items-center gap-x-4 text-sm sm:col-start-4 sm:justify-end">
          <a href={j.url} target="_blank" rel="noreferrer" className="py-1 text-soft underline decoration-line underline-offset-4 hover:text-ink">{j.publisher || SITES[j.source] || j.source}</a>
          {j.status ? <Link href={j.status === 'needs_answers' ? '/questions' : '/applications'} className={`font-semibold ${DONE[j.status][1]}`}>{DONE[j.status][0]}</Link>
            : !j.ats && <button className="btn min-h-10! px-3!" onClick={open}>{j.outside ? 'Open' : 'Open and fill'}</button>}
        </div>
      </div>
      {text !== null && <div className="max-h-96 overflow-y-auto border-t border-line px-5 py-4 whitespace-pre-line [overflow-wrap:anywhere] sm:pl-[8.6rem]"><p className="max-w-prose">{text}</p></div>}
    </li>
  )
}
