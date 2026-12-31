'use client'
import { CircleCheck, ChevronDown } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { Missing } from '@/lib/types'
import { ago, call, openJob, plural, useApi } from '../api'
import { sourceLabel } from '@/lib/source-label'
import { Empty, Heading, Loading, oops, toast } from '../ui'

type Open = Missing & { jobs: number; companies: string[]; postings: { id: number; title: string; company: string; posted_at: number; date_only: number; source: string; publisher: string; url: string; outside: boolean }[] }
type Saved = Omit<Missing, 'hint'> & { answer: string }
type Data = { open: Open[]; saved: Saved[] }

export default function Questions() {
  const { data, error, load } = useApi<Data>('questions', 4000)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [find, setFind] = useState('')
  const ready = Object.entries(draft).filter(([, v]) => v !== undefined)

  // don't lose typed answers by closing the tab
  useEffect(() => {
    if (!ready.length) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [ready.length])

  if (!data) return <Loading title="Questions" error={error} />
  const known = new Map<string, Missing | Saved>([...data.saved, ...data.open].map((q) => [q.key, q]))
  const set = (key: string, v: string) => setDraft((d) => ({ ...d, [key]: v }))

  async function save() {
    try {
      const { requeued } = await call<{ requeued: number }>('questions', 'POST', { answers: ready.map(([key, answer]) => ({ ...known.get(key), key, answer })) })
      setDraft({})
      toast(requeued ? `Saved. ${plural(requeued, 'job')} went back in the queue.` : 'Saved. Jobs go back in the queue once all their questions are answered.')
      await load()
    } catch (e) { oops(e) }
  }
  // same as on the Applications page, for a job the person would rather finish by hand
  async function open(job: Open['postings'][number]) {
    try {
      await openJob(job.id, job.outside)
      toast('The job is open. After you send it, press Mark as submitted in Applications, under Needs you.')
      await load()
    } catch (e) { oops(e) }
  }
  const saved = data.saved.filter((q) => `${q.label} ${q.answer}`.toLowerCase().includes(find.toLowerCase()))

  return (
    <>
      <Heading title="Questions" about="Answer once. Job Hunt reuses it for matching forms." extra={data.open.length > 0 && <span className="pill bg-wait-wash text-wait">{data.open.length} waiting</span>} />

      {data.open.length === 0 ? <Empty icon={CircleCheck} title="You’re all caught up" about="Any new application questions will appear here." /> : (
        <ol className="grid gap-3">
          {data.open.map((q) => (
            <li key={q.key} className="surface p-4 @2xl:p-5">
              <Ask q={q} value={draft[q.key] ?? ''} set={(v) => set(q.key, v)} />
              <p className="mt-4 text-xs text-soft">{q.jobs === 1 ? '1 job is' : `${q.jobs} jobs are`} waiting for this answer.</p>
              <ul className="mt-2 grid gap-2 @2xl:grid-cols-2 @4xl:grid-cols-3">
                {q.postings.slice(0, 6).map((job) => <li key={job.id} className="flex min-w-0 flex-col rounded-xl bg-paper px-3 py-2.5">
                  <a href={job.url} target="_blank" rel="noreferrer" className="text-[13px] font-medium underline-offset-4 hover:underline">{job.title}</a>
                  <p className="text-xs text-soft">{job.company}</p>
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-soft"><span>Posted {ago(job.posted_at, !!job.date_only)}</span><a href={job.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4">Source: {sourceLabel(job.source, job.publisher)}</a></p>
                  <div className="mt-auto pt-2.5"><button className="btn" onClick={() => open(job)}>{job.outside ? 'Open and fill it myself' : 'Open and fill'}</button></div>
                </li>)}
                {q.postings.length > 6 && <li className="self-center px-2 text-xs text-soft">And {q.postings.length - 6} more jobs</li>}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {data.saved.length > 0 && (
        <section className="mt-6">
          <details className="surface group">
            <summary className="flex min-h-13 items-center justify-between gap-3 px-4 font-semibold @2xl:px-5"><span className="flex items-center gap-2">Saved answers<span className="pill bg-ink/6 text-soft">{data.saved.length}</span></span><ChevronDown className="size-4 text-soft transition-transform group-open:rotate-180" aria-hidden /></summary>
            <div className="border-t border-line p-4 @2xl:p-5">
              <input className="line mb-4 max-w-sm" type="search" placeholder="Search saved answers" aria-label="Find an answer" value={find} onChange={(e) => setFind(e.target.value)} />
              <ul className="grid gap-5">{saved.map((q) => <li key={q.key} className="border-t border-line pt-5 first:border-0 first:pt-0"><Ask q={{ ...q, hint: '' }} value={draft[q.key] ?? q.answer} set={(v) => set(q.key, v)} /></li>)}</ul>
            </div>
          </details>
        </section>
      )}

      {ready.length > 0 && (
        <div data-savebar className="sticky bottom-4 z-10 mt-6 flex items-center justify-between gap-4 rounded-2xl bg-band py-3 pr-3 pl-5 text-white shadow-[0_18px_44px_rgb(18_11_25/.3)]">
          <span className="text-[13px] font-medium">{plural(ready.length, 'change')} not saved</span><button className="btn btn-go" onClick={save}>Save answers</button>
        </div>
      )}
    </>
  )
}

function Ask({ q, value, set }: { q: Missing; value: string; set: (v: string) => void }) {
  const many: string[] = q.type === 'checks' ? (() => { try { return [JSON.parse(value || '[]')].flat() } catch { return [] } })() : []
  const opts = q.type === 'checkbox' ? ['Tick this box', 'Leave these jobs out'] : q.options
  const pick = (o: string) => {
    if (q.type === 'checkbox') return set(o === opts[0] ? 'yes' : 'no')
    if (q.type !== 'checks') return set(o)
    const next = many.includes(o) ? many.filter((x) => x !== o) : [...many, o]
    set(next.length ? JSON.stringify(next) : '')
  }
  const on = (o: string) => (q.type === 'checkbox' ? value === (o === opts[0] ? 'yes' : 'no') : q.type === 'checks' ? many.includes(o) : value === o)
  const id = useId()
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="max-w-prose font-semibold">{q.label}</p>
      {q.hint && <p className="mt-0.5 max-w-prose text-[13px] text-soft">{q.hint}</p>}
      <div className="mt-3">
        {opts.length > 12 && q.type !== 'checks' ? (
          <select className="line max-w-md" aria-labelledby={id} value={value} onChange={(e) => set(e.target.value)}><option value="">Choose...</option>{opts.map((o) => <option key={o}>{o}</option>)}</select>
        ) : opts.length ? (
          <div className="flex flex-wrap gap-2">{opts.map((o) => <button key={o} type="button" className="chip" aria-pressed={on(o)} onClick={() => pick(o)}>{o}</button>)}</div>
        ) : q.type === 'textarea' || q.label.length > 90 ? (
          <textarea className="line" aria-labelledby={id} value={value} onChange={(e) => set(e.target.value)} />
        ) : <input className="line max-w-xl" type={q.type === 'date' ? 'date' : 'text'} aria-labelledby={id} value={value} onChange={(e) => set(e.target.value)} />}
      </div>
    </div>
  )
}
