import { get } from '@/lib/db.ts'
import { bad, idOf, ok } from '@/lib/http.ts'
import { getGreenhouseJob } from '@/lib/sources/boards.ts'
import { saveDetails } from '@/lib/sources/index.ts'
import type { Job } from '@/lib/types.ts'

export async function GET(_: Request, c: { params: Promise<{ id: string }> }) {
  const id = await idOf(c)
  const job = () => get<Job>('select * from jobs where id = ?', id)
  const j = job()
  if (!j) return bad('This job is gone.', 404)
  if (!j.description && j.source === 'greenhouse') await getGreenhouseJob(j.source_id).then((r) => saveDetails(id, r.content), () => {})
  return ok({ description: job()!.description })
}
