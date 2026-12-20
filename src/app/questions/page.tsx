'use client'
import { useEffect, useId, useState } from 'react'
import type { Missing } from '@/lib/types'
import { call, plural, useApi } from '../api'

type Open = Missing & { jobs: number; companies: string[] }
type Saved = Omit<Missing, 'hint'> & { answer: string }
type Data = { open: Open[]; saved: Saved[] }

export default function Questions() {
  const { data, error, load } = useApi<Data>('questions', 4000)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [find, setFind] = useState('')
  const ready = Object.entries(draft).filter(([, v]) => v !== undefined)

  // don't lose typed answers by closing the tab
  useEffect(() => {
    if (!ready.length) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [ready.length])

  if (!data) return <p className="py-20 text-soft" role="status">{error || 'Loading...'}</p>
  const known = new Map<string, Missing | Saved>([...data.saved, ...data.open].map((q) => [q.key, q]))
  const set = (key: string, v: string) => setDraft((d) => ({ ...d, [key]: v }))

  async function save() {
    try {
      const { requeued } = await call<{ requeued: number }>('questions', 'POST', { answers: ready.map(([key, answer]) => ({ ...known.get(key), key, answer })) })
      setDraft({})
      setNote(requeued ? `Saved. ${plural(requeued, 'job')} went back in the queue.` : 'Saved. Jobs go back in the queue once all their questions are answered.')
      await load()
    } catch (e) { setNote((e as Error).message) }
  }
  const saved = data.saved.filter((q) => `${q.label} ${q.answer}`.toLowerCase().includes(find.toLowerCase()))

  return (
    <>
      <h1 className="pt-10 text-3xl font-semibold">Questions</h1>
      <p className="mt-1 max-w-prose text-soft">These came up in application forms and your profile doesn't answer them. Answer once and it's used for every job that asks the same thing. Write {'{company}'} or {'{role}'} and the right name is put in.</p>
      {note && <p role="status" className="mt-5 rounded-xl bg-ink px-5 py-3 text-white">{note}</p>}

      {data.open.length === 0 ? <p className="mt-6 rounded-xl bg-sheet p-6">No questions are waiting. New ones show up here while the app applies.</p> : (
        <ol className="mt-6 grid gap-3">
          {data.open.map((q) => (
            <li key={q.key} className="rounded-xl bg-sheet p-5">
              <Ask q={q} value={draft[q.key] ?? ''} set={(v) => set(q.key, v)} />
              <p className="mt-3 text-sm text-soft">Asked by {q.companies.slice(0, 3).join(', ')}{q.companies.length > 3 && ` and ${q.companies.length - 3} more`}. {q.jobs === 1 ? '1 job is' : `${q.jobs} jobs are`} waiting for this.</p>
            </li>
          ))}
        </ol>
      )}

      {data.saved.length > 0 && (
        <section className="mt-12">
          <div className="flex flex-wrap items-end justify-between gap-3"><h2 className="text-xl font-semibold">Saved answers</h2>
            <input className="line w-64!" type="search" placeholder="Find an answer" aria-label="Find an answer" value={find} onChange={(e) => setFind(e.target.value)} /></div>
          <p className="text-soft">Change one here, or clear it to be asked again.</p>
          <ul className="mt-4 grid gap-3">{saved.map((q) => <li key={q.key} className="rounded-xl bg-sheet p-5"><Ask q={{ ...q, hint: '' }} value={draft[q.key] ?? q.answer} set={(v) => set(q.key, v)} /></li>)}</ul>
        </section>
      )}

      {ready.length > 0 && (
        <div className="sticky bottom-18 z-10 mt-6 flex items-center justify-between gap-4 rounded-xl bg-ink px-5 py-3 text-white shadow-lg md:bottom-4">
          <span>{plural(ready.length, 'change')} not saved</span><button className="btn btn-main" onClick={save}>Save answers</button>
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
      <p id={id} className="max-w-prose font-semibold [overflow-wrap:anywhere]">{q.label}</p>
      {q.hint && <p className="mt-1 max-w-prose text-sm text-soft">{q.hint}</p>}
      <div className="mt-3">
        {opts.length > 12 && q.type !== 'checks' ? (
          <select className="line max-w-md" aria-labelledby={id} value={value} onChange={(e) => set(e.target.value)}><option value="">Choose...</option>{opts.map((o) => <option key={o}>{o}</option>)}</select>
        ) : opts.length ? (
          <div className="flex flex-wrap gap-2">{opts.map((o) => <button key={o} type="button" className="chip py-2 text-left" aria-pressed={on(o)} onClick={() => pick(o)}>{o}</button>)}</div>
        ) : q.type === 'textarea' || q.label.length > 90 ? (
          <textarea className="line" aria-labelledby={id} value={value} onChange={(e) => set(e.target.value)} />
        ) : <input className="line max-w-xl" type={q.type === 'date' ? 'date' : 'text'} aria-labelledby={id} value={value} onChange={(e) => set(e.target.value)} />}
      </div>
    </div>
  )
}
