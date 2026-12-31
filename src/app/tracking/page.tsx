'use client'
import { ChevronDown, Mail, Radar, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import type { MailState } from '@/lib/mail'
import type { Tracked, Unsure } from '@/lib/track'
import type { Stage } from '@/lib/types'
import { call, plural, shortPlace, since, useApi } from '../api'
import { Empty, Heading, Loading, Notice, oops, Strip, toast } from '../ui'

type Data = { list: Tracked[]; unsure: Unsure[]; mail: MailState & { allowed: boolean } }

const NAME: Record<Stage, [string, string]> = {
  applied: ['Waiting', 'bg-ink/6 text-soft'], received: ['Received', 'bg-info-wash text-info'], todo: ['To do', 'bg-wait-wash text-wait'],
  interview: ['Interview', 'bg-sent-wash text-sent'], offer: ['Offer', 'bg-sent-wash text-sent'], rejected: ['Rejected', 'bg-bad-wash text-bad'],
}
const TABS: [string, string, Stage[]][] = [
  ['all', 'All', []], ['waiting', 'Waiting', ['applied', 'received']], ['todo', 'To do', ['todo']],
  ['interview', 'Interviews', ['interview']], ['offer', 'Offers', ['offer']], ['rejected', 'Rejected', ['rejected']],
]
const STEPS = ['Sent', 'Received', 'Interview', 'Answer']
const DONE: Record<Stage, number> = { applied: 1, received: 2, todo: 2, interview: 3, offer: 4, rejected: 4 }
const day = (t: number) => new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short' })
const QUIET = 14 * 86_400_000

export default function Tracking() {
  const { data, error, load } = useApi<Data>('tracking', (d) => (d?.mail.reading ? 5000 : 60_000))
  const [tab, setTab] = useState('all')
  if (!data) return <Loading title="Tracking" error={error} />
  const { list, unsure, mail } = data
  const wanted = TABS.find((t) => t[0] === tab)![2]
  const inside = (s: Stage[]) => list.filter((r) => !s.length || s.includes(r.stage))
  const rows = inside(wanted), answered = list.filter((r) => ['interview', 'offer', 'rejected'].includes(r.stage)).length
  const send = async (body: object, done: string) => { try { await call('tracking', 'POST', body); toast(done); await load() } catch (e) { oops(e) } }
  const check = async () => { try { await call('mail', 'POST', {}); await load() } catch (e) { oops(e) } }

  return (
    <>
      <Heading title="Tracking" about={list.length ? `${plural(list.length, 'application')} sent, ${plural(answered, 'answer')} so far.` : 'What happens after you apply.'}>
        {mail.connected && !mail.stopped && <button className="btn" disabled={mail.reading} onClick={check}><RefreshCw className={`size-4 ${mail.reading ? 'animate-spin' : ''}`} aria-hidden />{mail.reading ? 'Reading emails' : 'Check my email'}</button>}
      </Heading>

      {mail.allowed && !mail.connected && (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 cherry rounded-[14px] p-4 @2xl:px-6">
          <div className="min-w-0"><p className="font-display text-lg leading-6 font-semibold">Let your email update this page</p><p className="mt-0.5 text-[13px] text-band-ink/80">Rejections, interviews and receipts are found in your inbox and added here.</p></div>
          <Link href="/settings#email" className="btn btn-go"><Mail className="size-4" aria-hidden />Connect Gmail</Link>
        </section>
      )}
      {mail.error && <Notice>{mail.error}{mail.stopped && <> <Link href="/settings#email" className="underline">Open Settings</Link></>}</Notice>}
      {mail.connected && !mail.error && <p className="-mt-3 mb-4 text-[13px] text-soft">{mail.checkedAt ? `Email checked ${since(mail.checkedAt)}` : 'Reading your job emails for the first time'}</p>}

      {unsure.length > 0 && (
        <section className="surface mb-4 divide-y divide-line">
          <h2 className="px-4 py-3 text-base font-semibold tracking-tight @2xl:px-5">Which job is this about?</h2>
          {unsure.map((e) => (
            <div key={e.id} className="grid gap-2 px-4 py-3.5 @2xl:px-5">
              <p className="font-medium break-words">{e.subject}</p>
              <p className="text-[13px] text-soft">{e.sender}, {day(e.at)}. It looks like: {NAME[e.kind as Stage][0].toLowerCase()}.</p>
              <div className="flex flex-wrap items-center gap-2">
                <select className="line mt-0! max-w-md" aria-label={`Job for ${e.subject}`} value="" onChange={(x) => send({ event: e.id, id: Number(x.target.value) }, 'Added to that job')}>
                  <option value="">Choose the job...</option>{e.choices.map((c) => <option key={c.id} value={c.id}>{c.title}, {c.company}</option>)}
                </select>
                <button className="btn-text" onClick={() => send({ event: e.id, id: null }, 'Ignored')}>None of these</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <Strip className="tabs" role="group" aria-label="Filter by status">
        {TABS.map(([id, label, s]) => <button key={id} className="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}<span className="n">{inside(s).length}</span></button>)}
      </Strip>

      <div className="mt-3">
        {rows.length === 0 ? (
          <Empty icon={Radar} title={list.length ? 'Nothing here right now.' : 'You have not sent any applications yet.'} about={!list.length && <>Go to <Link href="/" className="underline underline-offset-4">Jobs</Link> and apply. Each one shows up here after it is sent.</>} />
        ) : <ul className="surface divide-y divide-line overflow-hidden">{rows.map((r) => <Item key={r.id} r={r} send={send} />)}</ul>}
      </div>
    </>
  )
}

function Item({ r, send }: { r: Tracked; send: (body: object, done: string) => void }) {
  const [label, look] = NAME[r.stage], done = DONE[r.stage], mails = r.events.filter((e) => e.mail_id), last = mails.at(-1)
  const waiting = r.stage === 'applied' || r.stage === 'received', quiet = waiting && Date.now() - r.news_at > QUIET
  return (
    <li className="row grid gap-x-6 gap-y-3 px-4 py-4 @2xl:px-5 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <a href={r.url} target="_blank" rel="noreferrer" className="group min-w-0 text-[15px] leading-snug font-semibold"><span className="title">{r.title}</span></a>
          <span className={`pill shrink-0 @3xl:hidden ${look}`}>{label}</span>
        </div>
        <p className="text-[13px] text-soft"><span className="font-medium text-ink">{r.company}</span>{r.location && `, ${shortPlace(r.location)}`}</p>
        <p className="mt-1 text-xs text-soft">Sent {day(r.applied_at)}{last && `, last email ${day(last.at)}`}{quiet && `. No news for ${plural(Math.floor((Date.now() - r.news_at) / 86_400_000), 'day')}`}{r.closed === 1 && waiting && '. The job post is closed now'}</p>
        {last && waiting === false && <p className="mt-2 max-w-prose text-[13px] break-words">“{last.quote}”</p>}
      </div>
      <div className="grid content-start gap-2.5">
        <div className="hidden justify-between gap-2 @3xl:flex"><span className={`pill ${look}`}>{label}</span></div>
        <ol className="grid grid-cols-4 gap-1" aria-label={`Step ${done} of 4`}>
          {STEPS.map((s, i) => <li key={s} className={`border-t-3 pt-1 text-[11px] ${i < done ? (r.stage === 'rejected' && i === 3 ? 'border-bad text-ink' : r.stage === 'rejected' && i === 2 && !r.events.some((e) => e.kind === 'interview') ? 'border-line text-soft' : 'border-fresh text-ink') : 'border-line text-soft'}`}>{s}</li>)}
        </ol>
      </div>
      <details className="group @3xl:col-span-2">
        <summary className="btn-text -ml-2.5 text-[13px]">History and status<ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden /></summary>
        <div className="mt-2 rounded-xl bg-paper p-4 text-[13px]">
          <ol className="grid gap-3">
            {[...r.events].reverse().map((e) => (
              <li key={e.id} className="grid gap-x-4 gap-y-0.5 @xl:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
                <span className="text-soft">{day(e.at)}</span>
                {e.mail_id ? <span className="min-w-0 break-words"><b className="font-semibold">{NAME[e.kind as Stage][0]}:</b> {e.subject}<span className="block text-soft">{e.sender}</span></span> : <span>You set this to {NAME[e.kind as Stage][0].toLowerCase()}</span>}
                {e.mail_id && <button className="btn-text -ml-2.5 justify-self-start @xl:ml-0" onClick={() => send({ event: e.id, id: null }, 'Removed from this job')}>Not this job</button>}
              </li>
            ))}
            <li className="grid gap-x-4 @xl:grid-cols-[4.5rem_minmax(0,1fr)]"><span className="text-soft">{day(r.applied_at)}</span><span>Application sent{r.confirmed ? ', confirmed by the company' : ''}</span></li>
          </ol>
          <label className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3"><span className="text-soft">Change the status</span>
            <select className="line mt-0! w-auto!" value={r.stage} onChange={(e) => send({ id: r.id, stage: e.target.value }, 'Status changed')}>{(Object.keys(NAME) as Stage[]).map((s) => <option key={s} value={s}>{NAME[s][0]}</option>)}</select></label>
        </div>
      </details>
    </li>
  )
}
