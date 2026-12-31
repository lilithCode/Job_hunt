import { all, get, getSettings } from '@/lib/db.ts'
import { ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'
import { openQuestions } from '@/lib/queue.ts'
import { tracking } from '@/lib/track.ts'
import { restInfo } from '@/lib/usage.ts'
import { isRefreshing } from '@/lib/sources/index.ts'

export const dynamic = 'force-dynamic'

export const GET = mine((_, me) => {
  const { list, unsure } = tracking()
  return ok({
    email: me.email, replies: unsure.length + list.filter((r) => r.stage === 'todo').length,
    counts: Object.fromEntries(all<{ status: string; n: number }>('select status, count(*) n from applications group by 1').map((r) => [r.status, r.n])),
    questions: openQuestions().length, paused: getSettings().paused, auto: getSettings().autoApply, reading: isRefreshing(), rest: restInfo(),
    jobs: get<{ n: number }>('select count(*) n from jobs where closed = 0')!.n,
    readAt: get<{ t: number }>('select max(checked_at) t from sources')!.t || 0,
  })
})
