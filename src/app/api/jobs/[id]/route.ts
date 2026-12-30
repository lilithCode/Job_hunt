import { get } from '@/lib/db.ts'
import { bad, idOf, ok } from '@/lib/http.ts'
import { getGreenhouseJob } from '@/lib/sources/boards.ts'
import { saveDetails } from '@/lib/sources/index.ts'
import { mine } from '@/lib/session.ts'
import type { Job } from '@/lib/types.ts'

export const GET = mine(async (_, __, c: { params: Promise<{ id: string }> }) => {
  const id = await idOf(c)
  const job = () => get<Job>('select * from jobs where id = ?', id)
  const j = job()
  if (!j) return bad('This job is gone.', 404)
  if (!j.description && j.source === 'greenhouse') await getGreenhouseJob(j.source_id).then((r) => saveDetails(id, r.content), () => {})
  return ok({ description: job()!.description })
})
