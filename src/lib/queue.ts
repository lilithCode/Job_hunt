import { all, get, getSettings, run, transaction } from './db.ts'
import { opensOutside } from './ats.ts'
import type { Application, Field, Job, Missing } from './types.ts'

const DAY = 86_400_000
// time to press Undo before the first application goes out
export const UNDO_MS = 10_000
const ACTIVE = `('queued','running','applied','needs_answers','needs_you')`

export type QueueResult = { added: number; already: number; companyLimit: number; byHand: number }

export function enqueue(ids: number[]): QueueResult {
  const s = getSettings(), now = Date.now()
  const out: QueueResult = { added: 0, already: 0, companyLimit: 0, byHand: 0 }
  transaction(() => {
    const sent = new Map(
      all<{ c: string; n: number }>(
        `select lower(j.company) c, count(*) n from applications a join jobs j on j.id = a.job_id where a.status in ${ACTIVE} and a.created_at > ? group by 1`,
        now - s.perCompanyDays * DAY).map((r) => [r.c, r.n]))
    // newest jobs first, so the company limit keeps the freshest ones
    const jobs = ids.map((id) => get<Job>('select * from jobs where id = ?', id)).filter((j): j is Job => !!j && !j.closed).sort((a, b) => b.posted_at - a.posted_at)
    for (const j of jobs) {
      if (!j.ats) { out.byHand++; continue }
      const before = get<{ status: string }>(
        'select a.status from applications a join jobs j on j.id = a.job_id where a.job_id = ? or (j.dupe_key = ? and j.location = ?) limit 1', j.id, j.dupe_key, j.location)
      if (before && before.status !== 'skipped' && before.status !== 'failed') { out.already++; continue }
      const c = j.company.toLowerCase(), n = sent.get(c) || 0
      if (s.perCompany && n >= s.perCompany) { out.companyLimit++; continue }
      sent.set(c, n + 1)
      run(`insert into applications (job_id, status, created_at, updated_at) values (?, 'queued', ?, ?)
           on conflict (job_id) do update set status = 'queued', reason = '', missing = '[]', step = '', assist = 0, created_at = excluded.created_at, updated_at = excluded.updated_at`, j.id, now, now)
      out.added++
    }
  })
  return out
}

export const setApp = (id: number, patch: Partial<Application>) => {
  const keys = Object.keys(patch) as (keyof Application)[]
  run(`update applications set ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? where id = ?`, ...keys.map((k) => patch[k] as string | number | null), Date.now(), id)
}

export const appliedToday = () => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return get<{ n: number }>(`select count(*) n from applications where applied_at >= ?`, start.getTime())!.n
}

export type WaitingJob = { id: number; title: string; company: string; posted_at: number; date_only: number; source: string; publisher: string; url: string; outside: boolean }
export type OpenQuestion = Missing & { jobs: number; companies: string[]; postings: WaitingJob[] }

// every unanswered question once, the one blocking the most jobs first
export function openQuestions(): OpenQuestion[] {
  const map = new Map<string, OpenQuestion>()
  for (const r of all<{ missing: string; apply_url: string } & WaitingJob>(`select a.missing, j.id, j.title, j.company, j.posted_at, j.date_only, j.source, j.publisher, j.url, j.apply_url from applications a join jobs j on j.id = a.job_id where a.status = 'needs_answers' order by j.posted_at desc`)) {
    for (const m of JSON.parse(r.missing) as Missing[]) {
      const q = map.get(m.key) || { ...m, jobs: 0, companies: [], postings: [] }
      q.jobs++
      if (!q.companies.includes(r.company)) q.companies.push(r.company)
      q.postings.push({ id: r.id, title: r.title, company: r.company, posted_at: r.posted_at, date_only: r.date_only, source: r.source, publisher: r.publisher, url: r.url, outside: opensOutside(r.apply_url || r.url) })
      map.set(m.key, q)
    }
  }
  const saved = new Set(all<{ key: string }>('select key from answers').map((a) => a.key))
  return [...map.values()].filter((q) => !saved.has(q.key)).sort((a, b) => b.jobs - a.jobs)
}

export function saveAnswers(list: (Pick<Field, 'label' | 'type' | 'options'> & { key: string; answer: string })[]) {
  for (const a of list) {
    if (!a.answer.trim()) run('delete from answers where key = ?', a.key)
    else run(`insert into answers values (?, ?, ?, ?, ?, ?) on conflict (key) do update set answer = excluded.answer, updated_at = excluded.updated_at`,
      a.key, a.label, a.type, JSON.stringify(a.options || []), a.answer.trim(), Date.now())
  }
  return requeueAnswered()
}

// jobs whose questions are now all answered go back in the queue
export function requeueAnswered() {
  const saved = new Set(all<{ key: string }>('select key from answers').map((a) => a.key))
  let n = 0
  for (const a of all<Application>(`select * from applications where status = 'needs_answers'`)) {
    if ((JSON.parse(a.missing) as Missing[]).every((m) => saved.has(m.key))) { setApp(a.id, { status: 'queued', reason: '', missing: '[]' }); n++ }
  }
  return n
}
