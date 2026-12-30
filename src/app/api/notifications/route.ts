import { all, getSettings } from '@/lib/db.ts'
import { ok } from '@/lib/http.ts'
import { findJobs } from '@/lib/search.ts'

export const dynamic = 'force-dynamic'

export function GET(req: Request) {
  const url = new URL(req.url)
  const cursor = Date.now()
  if (url.searchParams.has('baseline')) return ok({ cursor })

  const since = Math.max(0, Number(url.searchParams.get('since')) || 0)
  const applications = all<{ id: number; status: string; title: string; company: string; reason: string; confirmed: number; updated_at: number }>(
    `select a.id, a.status, j.title, j.company, a.reason, a.confirmed, a.updated_at from applications a join jobs j on j.id = a.job_id
     where a.updated_at > ? and a.updated_at <= ? order by a.updated_at asc limit 200`, since, cursor)
  const closedJobs = all<{ id: number; title: string; company: string }>(
    `select j.id, j.title, j.company from jobs j where j.closed_at > ? and j.closed_at <= ?
     and exists (select 1 from applications a where a.job_id = j.id) order by j.closed_at asc limit 3`, since, cursor)
  const closedJobCount = all<{ n: number }>(
    `select count(*) n from jobs j where j.closed_at > ? and j.closed_at <= ?
     and exists (select 1 from applications a where a.job_id = j.id)`, since, cursor)[0]?.n || 0
  const freshMatches = findJobs(getSettings().search).filter((job) => job.first_seen_at > since && job.first_seen_at <= cursor)
  const jobs = freshMatches.slice(0, 3).map(({ id, title, company }) => ({ id, title, company }))
  const jobCount = freshMatches.length
  return ok({ cursor, applications, closedJobs, closedJobCount, jobs, jobCount })
}
