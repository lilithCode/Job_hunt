import { get, getProfile, run } from '@/lib/db.ts'
import { isOffLimits } from '@/lib/ats.ts'
import { resumeFile } from '@/lib/apply/worker.ts'
import { bad, ok } from '@/lib/http.ts'
import { enqueue, UNDO_MS } from '@/lib/queue.ts'
import type { Job } from '@/lib/types.ts'

export async function POST(req: Request) {
  const { ids, open } = (await req.json()) as { ids?: number[]; open?: number }
  const p = getProfile()
  if (!p.firstName || !p.lastName || !p.email) return bad('Add your name and email to your profile first.')
  if (!resumeFile()) return bad('Add your resume to your profile first.')
  if (ids) return ok({ ...enqueue(ids.filter(Number.isInteger)), undoMs: UNDO_MS })

  // one job the person finishes in a window
  const job = open && get<Job>('select * from jobs where id = ?', open)
  if (!job) return bad('This job is gone.', 404)
  const link = job.apply_url || job.url, byHand = isOffLimits(link), now = Date.now()
  const reason = byHand ? `Apply on ${job.publisher || 'the site'}, then mark it as applied here.` : 'Finish this one in the window that opened.'
  run(`insert into applications (job_id, status, reason, assist, created_at, updated_at) values (?, 'needs_you', ?, ?, ?, ?)
       on conflict (job_id) do update set status = 'needs_you', reason = excluded.reason, assist = excluded.assist, updated_at = excluded.updated_at`, job.id, reason, byHand ? 0 : 1, now, now)
  return ok({ link: byHand ? link : null })
}
