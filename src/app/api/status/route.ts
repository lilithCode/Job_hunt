import { all, get, getSettings } from '@/lib/db.ts'
import { ok } from '@/lib/http.ts'
import { openQuestions } from '@/lib/queue.ts'
import { isRefreshing } from '@/lib/sources/index.ts'

export const dynamic = 'force-dynamic'

export const GET = () => ok({
  counts: Object.fromEntries(all<{ status: string; n: number }>('select status, count(*) n from applications group by 1').map((r) => [r.status, r.n])),
  questions: openQuestions().length, paused: getSettings().paused, reading: isRefreshing(),
  jobs: get<{ n: number }>('select count(*) n from jobs where closed = 0')!.n,
  readAt: get<{ t: number }>('select max(checked_at) t from sources')!.t || 0,
})
