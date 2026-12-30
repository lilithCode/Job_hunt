import { all } from '@/lib/db.ts'
import { ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'
import { openQuestions, saveAnswers } from '@/lib/queue.ts'

export const dynamic = 'force-dynamic'

export const GET = mine(() => ok({
  open: openQuestions(),
  saved: all<{ options: string }>('select * from answers order by updated_at desc').map((a) => ({ ...a, options: JSON.parse(a.options) })),
}))
export const POST = mine(async (req) => {
  const { answers } = (await req.json()) as { answers: Parameters<typeof saveAnswers>[0] }
  return ok({ requeued: saveAnswers(answers) })
})
