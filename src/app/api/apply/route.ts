import { get, getProfile, run } from '@/lib/db.ts'
import { isOffLimits, opensOutside } from '@/lib/ats.ts'
import { findCompanyPost } from '@/lib/apply/find.ts'
import { resumeFile, siteName } from '@/lib/apply/worker.ts'
import { bad, ok } from '@/lib/http.ts'
import { enqueue, UNDO_MS } from '@/lib/queue.ts'
import { mine } from '@/lib/session.ts'
import type { Job } from '@/lib/types.ts'

export const POST = mine(async (req) => {
  const { ids, open } = (await req.json()) as { ids?: number[]; open?: number }
  const p = getProfile()
  if (!p.firstName || !p.lastName || !p.email) return bad('Add your name and email to your profile first.')
  if (!resumeFile()) return bad('Add your resume to your profile first.')
  if (ids) return ok({ ...enqueue(ids.filter(Number.isInteger)), undoMs: UNDO_MS })

  // one job the person finishes in a window
  let job = open && get<Job>('select * from jobs where id = ?', open)
  if (!job) return bad('This job is gone.', 404)
  // a job board post opens on the company's own page when the same job is there
  if (!job.ats && !isOffLimits(job.url)) {
    const real = await findCompanyPost(job).catch(() => null)
    if (real && real.id !== job.id) {
      run(`delete from applications where job_id = ? and status != 'applied'`, job.id)
      job = real
    }
  }
  const link = job.apply_url || job.url, now = Date.now()
  const outside = opensOutside(link)
  const reason = outside ? `Opened on ${siteName(job)}. Mark it as applied after you send it.` : 'Opened in the app window. Press Fill my details there, check the form and send it.'
  run(`insert into applications (job_id, status, reason, assist, created_at, updated_at) values (?, 'needs_you', ?, ?, ?, ?)
       on conflict (job_id) do update set status = 'needs_you', reason = excluded.reason, assist = excluded.assist, updated_at = excluded.updated_at`, job.id, reason, outside ? 0 : 1, now, now)
  return ok({ link: outside ? link : null })
})
