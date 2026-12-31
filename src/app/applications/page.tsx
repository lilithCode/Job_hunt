'use client'
import { ChevronDown, CirclePause, CirclePlay, Send, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import type { Application } from '@/lib/types'
import { ago, call, openJob, plural, shortPlace, since, useApi } from '../api'
import { sourceLabel } from '@/lib/source-label'
import { Empty, Heading, Loading, Notice, oops, Strip } from '../ui'

type Row = Application & { title: string; company: string; location: string; url: string; apply_url: string; ats: string; source: string; publisher: string; posted_at: number; date_only: number; outside: boolean; closed: number }
type Data = { paused: boolean; today: number; dailyLimit: number; list: Row[] }

const TABS: [string, string, string[]][] = [
  ['all', 'All', []], ['going', 'In progress', ['queued', 'running']], ['applied', 'Submitted', ['applied']],
  ['asks', 'Has questions', ['needs_answers']], ['you', 'Needs you', ['needs_you']], ['no', 'Failed or closed', ['failed', 'skipped']],
]
const LOOK: Record<string, [string, string]> = {
  queued: ['In the queue', 'bg-ink/6 text-soft'], running: ['Applying now', 'bg-info-wash text-info'], applied: ['Applied', 'bg-sent-wash text-sent'],
  needs_answers: ['Has questions', 'bg-wait-wash text-wait'], needs_you: ['Needs you', 'bg-wait-wash text-wait'], failed: ['Failed', 'bg-bad-wash text-bad'], skipped: ['Closed', 'bg-ink/6 text-soft'],
}

export default function Applications() {
  const { data, error, load } = useApi<Data>('applications', (d) => (d && !d.paused && d.list.some((r) => ['queued', 'running'].includes(r.status)) ? 3000 : 30_000))
  const [tab, setTab] = useState('all')
  const [show, setShow] = useState(100)
  if (!data) return <Loading title="Applications" error={error} />

  const n = (s: string[]) => data.list.filter((r) => !s.length || s.includes(r.status)).length
  const wanted = TABS.find((t) => t[0] === tab)![2]
  const rows = data.list.filter((r) => !wanted.length || wanted.includes(r.status))
  const going = n(['queued', 'running'])
  const act = async (action: string, ids?: number[]) => {
    try { await call('applications', 'POST', { action, ids }); await load() } catch (e) { oops(e) }
  }
  const full = data.today >= data.dailyLimit

  return (
    <>
      <Heading title="Applications" about={`${plural(data.today, 'application')} sent today, limit ${data.dailyLimit}`}>
        {going > 0 && <>
          <button className="btn" onClick={() => act(data.paused ? 'resume' : 'pause')}>{data.paused ? <CirclePlay className="size-4" aria-hidden /> : <CirclePause className="size-4" aria-hidden />}{data.paused ? 'Continue' : 'Pause'}</button>
          <button className="btn" onClick={() => act('cancel')}><Trash2 className="size-4" aria-hidden />Empty the queue</button>
        </>}
      </Heading>
      {full && going > 0 && <Notice>You reached today's limit. The rest will go out tomorrow, or raise the limit in <Link href="/settings" className="underline">Settings</Link>.</Notice>}

      <Strip className="tabs" role="group" aria-label="Filter applications">
        {TABS.map(([id, label, s]) => <button key={id} className="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}<span className="n">{n(s)}</span></button>)}
      </Strip>

      <details className="group mt-2 text-[13px] text-soft">
        <summary className="btn-text -ml-2.5">How status works<ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden /></summary>
        <p className="mt-1 max-w-2xl">“Submitted” means the form was sent. What the company answers is on the <Link href="/tracking" className="underline underline-offset-4">Tracking</Link> page. A closed job does not tell you the outcome.</p>
      </details>

      <div className="mt-2">
        {rows.length === 0 ? (
          <Empty icon={Send} title={data.list.length ? 'Nothing here right now.' : 'You have not applied to anything yet.'}
            about={!data.list.length && <>Go to <Link href="/" className="underline underline-offset-4">Jobs</Link>, choose what you want and press Apply.</>} />
        ) : <ul className="surface divide-y divide-line overflow-hidden">{rows.slice(0, show).map((r) => <Item key={r.id} r={r} act={act} load={load} />)}</ul>}
      </div>
      {rows.length > show && <button className="btn mx-auto mt-5 flex" onClick={() => setShow(show + 100)}>Show more</button>}
    </>
  )
}

function Item({ r, act, load }: { r: Row; act: (a: string, ids?: number[]) => void; load: () => void }) {
  const [open, setOpen] = useState(false)
  const sent: { label: string; value: string }[] = JSON.parse(r.sent)
  const asks: { label: string }[] = JSON.parse(r.missing)
  const [defaultLabel, look] = LOOK[r.status]
  const label = r.status === 'applied' ? (r.confirmed ? 'Site confirmed' : 'Submitted') : defaultLabel
  const again = r.step === 'unconfirmed'
  async function window_() {
    try {
      await openJob(r.job_id, r.outside)
      load()
    } catch (e) { oops(e) }
  }
  const why = r.status === 'needs_answers' ? `${plural(asks.length, 'question')} to answer: ${asks.slice(0, 2).map((a) => a.label.slice(0, 90)).join('; ')}${asks.length > 2 ? ` and ${asks.length - 2} more` : ''}` : r.reason || (r.status === 'applied' && !r.confirmed ? 'Submission recorded; confirmation details are not available for this older record.' : '')
  const mine = ['needs_you', 'needs_answers', 'failed'].includes(r.status)
  const recheck = r.status === 'needs_you' && !r.ats
  return (
    <li className="row grid gap-x-6 gap-y-2 px-4 py-3.5 @md:grid-cols-[minmax(0,1fr)_auto] @2xl:px-5">
      <div className="min-w-0">
        <a href={r.url} target="_blank" rel="noreferrer" className="group text-[15px] leading-snug font-semibold"><span className="title">{r.title}</span></a>
        <p className="text-[13px] text-soft"><span className="font-medium text-ink">{r.company}</span>{r.location && `, ${shortPlace(r.location)}`}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-soft">
          <span>Posted {ago(r.posted_at, !!r.date_only)}</span>
          <a href={r.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-fresh-deep">Source: {sourceLabel(r.source, r.publisher)}</a>
        </p>
      </div>
      <p className="row-start-1 flex flex-wrap items-center justify-between gap-2 text-xs text-soft @md:col-start-2 @md:grid @md:content-start @md:justify-items-end @md:gap-1"><span className={`pill ${look}`}>{label}</span>Updated {since(r.applied_at || r.updated_at)}</p>
      {why && <p className="max-w-prose text-[13px] @md:col-span-2">{why}</p>}
      {r.closed === 1 && <p className="text-[13px] font-medium text-wait @md:col-span-2">The public job posting is closed. This does not indicate whether your application was accepted or rejected.</p>}
      {(mine || sent.length > 0 || r.shot || r.status !== 'applied' || r.closed === 1) && (
        <div className="flex flex-wrap items-center gap-2 empty:hidden @md:col-span-2">
          {r.status === 'needs_answers' && <Link href="/questions" className="btn btn-main">Answer</Link>}
          {mine && <button className="btn" onClick={window_}>{r.outside ? 'Open and fill it myself' : 'Open and fill'}</button>}
          {recheck && <button className="btn" onClick={() => act('retry', [r.id])}>Recheck company page</button>}
          {['needs_you', 'failed'].includes(r.status) && <button className="btn" onClick={() => act('applied', [r.id])}>Mark as submitted</button>}
          <span className="-ml-2.5 flex flex-wrap empty:hidden">
            {['failed', 'needs_you'].includes(r.status) && !recheck && !again && (!!r.ats || !r.outside) && <button className="btn-text" onClick={() => act('retry', [r.id])}>Try again</button>}
            {sent.length > 0 && <button className="btn-text" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'See'} what was filled in</button>}
            {r.shot && <a className="btn-text" href={`/api/shots/${r.id}`} target="_blank" rel="noreferrer">See the page</a>}
            {r.status !== 'running' && r.status !== 'applied' && <button className="btn-text" onClick={() => act('remove', [r.id])}>Remove</button>}
          </span>
        </div>
      )}
      {open && <dl className="grid gap-x-6 gap-y-2 rounded-xl bg-paper p-4 text-[13px] @md:col-span-2 @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">{sent.map((s, i) => <div key={i} className="contents"><dt className="text-soft">{s.label}</dt><dd className="mb-2 min-w-0 whitespace-pre-line @md:mb-0">{s.value}</dd></div>)}</dl>}
    </li>
  )
}
