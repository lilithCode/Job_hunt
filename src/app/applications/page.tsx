'use client'
import Link from 'next/link'
import { useState } from 'react'
import type { Application } from '@/lib/types'
import { call, openJob, plural, shortPlace, since, useApi } from '../api'

type Row = Application & { title: string; company: string; location: string; url: string; apply_url: string; ats: string; publisher: string; posted_at: number; outside: boolean }
type Data = { paused: boolean; today: number; dailyLimit: number; list: Row[] }

const TABS: [string, string, string[]][] = [
  ['all', 'All', []], ['going', 'In progress', ['queued', 'running']], ['applied', 'Applied', ['applied']],
  ['asks', 'Has questions', ['needs_answers']], ['you', 'Needs you', ['needs_you']], ['no', 'Failed or closed', ['failed', 'skipped']],
]
const LOOK: Record<string, [string, string]> = {
  queued: ['In the queue', 'bg-paper text-soft'], running: ['Applying now', 'bg-fresh-wash text-fresh-deep'], applied: ['Applied', 'bg-sent-wash text-sent'],
  needs_answers: ['Has questions', 'bg-wait-wash text-wait'], needs_you: ['Needs you', 'bg-wait-wash text-wait'], failed: ['Failed', 'bg-wait-wash text-wait'], skipped: ['Closed', 'bg-paper text-soft'],
}

export default function Applications() {
  const { data, error, load } = useApi<Data>('applications', 2500)
  const [tab, setTab] = useState('all')
  const [show, setShow] = useState(100)
  const [note, setNote] = useState('')
  if (!data) return <p className="py-20 text-soft" role="status">{error || 'Loading...'}</p>

  const n = (s: string[]) => data.list.filter((r) => !s.length || s.includes(r.status)).length
  const wanted = TABS.find((t) => t[0] === tab)![2]
  const rows = data.list.filter((r) => !wanted.length || wanted.includes(r.status))
  const going = n(['queued', 'running'])
  const act = async (action: string, ids?: number[]) => {
    try { await call('applications', 'POST', { action, ids }); setNote(''); await load() } catch (e) { setNote((e as Error).message) }
  }
  const full = data.today >= data.dailyLimit

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4 pt-10">
        <div>
          <h1 className="text-3xl font-semibold">Applications</h1>
          <p className="mt-1 text-soft">{plural(data.today, 'application')} sent today. Your daily limit is {data.dailyLimit}.</p>
        </div>
        {going > 0 && (
          <div className="flex gap-2">
            <button className="btn" onClick={() => act(data.paused ? 'resume' : 'pause')}>{data.paused ? 'Continue' : 'Pause'}</button>
            <button className="btn" onClick={() => act('cancel')}>Empty the queue</button>
          </div>
        )}
      </div>
      {full && going > 0 && <p className="mt-5 rounded-xl bg-wait-wash px-5 py-3 text-wait">You reached today's limit. The rest will go out tomorrow, or raise the limit in <Link href="/settings" className="underline">Settings</Link>.</p>}
      {note && <p role="alert" className="mt-5 rounded-xl bg-wait-wash px-5 py-3 text-wait">{note}</p>}

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Show">
        {TABS.map(([id, label, s]) => <button key={id} className="chip" aria-pressed={tab === id} onClick={() => setTab(id)}>{label} <span className="tabular-nums opacity-70">{n(s)}</span></button>)}
      </div>

      {rows.length === 0 && (
        <div className="mt-6 rounded-xl bg-sheet p-6"><p className="font-medium">{data.list.length ? 'Nothing here right now.' : 'You have not applied to anything yet.'}</p>
          {!data.list.length && <p className="mt-1 text-soft">Go to <Link href="/" className="underline underline-offset-4">Jobs</Link>, choose what you want and press Apply.</p>}</div>
      )}
      <ul className="mt-6 overflow-hidden rounded-xl bg-sheet empty:hidden">{rows.slice(0, show).map((r) => <Item key={r.id} r={r} act={act} say={setNote} load={load} />)}</ul>
      {rows.length > show && <button className="btn mx-auto mt-5 flex" onClick={() => setShow(show + 100)}>Show more</button>}
    </>
  )
}

function Item({ r, act, say, load }: { r: Row; act: (a: string, ids?: number[]) => void; say: (s: string) => void; load: () => void }) {
  const [open, setOpen] = useState(false)
  const sent: { label: string; value: string }[] = JSON.parse(r.sent)
  const asks: { label: string }[] = JSON.parse(r.missing)
  const [label, look] = LOOK[r.status]
  const again = r.step === 'unconfirmed'
  async function window_() {
    try {
      await openJob(r.job_id, r.outside)
      load()
    } catch (e) { say((e as Error).message) }
  }
  const why = r.status === 'needs_answers' ? `${plural(asks.length, 'question')} to answer: ${asks.slice(0, 2).map((a) => a.label.slice(0, 90)).join('; ')}${asks.length > 2 ? ` and ${asks.length - 2} more` : ''}` : r.reason
  const mine = ['needs_you', 'needs_answers', 'failed'].includes(r.status)
  return (
    <li className="grid gap-x-6 gap-y-2 border-b border-line px-4 py-4 last:border-0 sm:grid-cols-[1fr_auto] sm:px-5">
      <div className="min-w-0">
        <a href={r.url} target="_blank" rel="noreferrer" className="font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline">{r.title}</a>
        <p className="text-soft [overflow-wrap:anywhere]"><span className="text-ink">{r.company}</span>{r.location && `, ${shortPlace(r.location)}`}</p>
      </div>
      <span className="row-start-1 flex items-center gap-3 justify-self-start text-sm sm:col-start-2 sm:justify-self-end"><span className={`rounded-full px-3 py-0.5 font-semibold ${look}`}>{label}</span><span className="text-soft">{since(r.applied_at || r.updated_at)}</span></span>
      {why && <p className="max-w-prose text-[0.95rem] text-ink/80 sm:col-span-2">{why}</p>}
      {(mine || sent.length > 0 || r.shot || r.status !== 'applied') && (
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          {r.status === 'needs_answers' && <Link href="/questions" className="btn btn-sm">Answer</Link>}
          {mine && <button className="btn btn-sm" onClick={window_}>{r.outside ? 'Open' : 'Open and fill'}</button>}
          {['needs_you', 'failed'].includes(r.status) && <button className="btn btn-sm" onClick={() => act('applied', [r.id])}>Mark as applied</button>}
          <span className="flex flex-wrap text-sm">
            {['failed', 'needs_you'].includes(r.status) && !again && !r.outside && <button className="btn-text" onClick={() => act('retry', [r.id])}>Try again</button>}
            {sent.length > 0 && <button className="btn-text" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'See'} what was filled in</button>}
            {r.shot && <a className="btn-text flex items-center" href={`/api/shots/${r.id}`} target="_blank" rel="noreferrer">See the page</a>}
            {r.status !== 'running' && r.status !== 'applied' && <button className="btn-text" onClick={() => act('remove', [r.id])}>Remove</button>}
          </span>
        </div>
      )}
      {open && <dl className="grid gap-x-6 sm:col-span-2 gap-y-2 rounded-lg bg-paper p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">{sent.map((s, i) => <div key={i} className="contents"><dt className="text-soft">{s.label}</dt><dd className="mb-2 whitespace-pre-line [overflow-wrap:anywhere] sm:mb-0">{s.value}</dd></div>)}</dl>}
    </li>
  )
}
