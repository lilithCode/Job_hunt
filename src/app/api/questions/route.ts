import { all } from '@/lib/db.ts'
import { ok } from '@/lib/http.ts'
import { openQuestions, saveAnswers } from '@/lib/queue.ts'

export const dynamic = 'force-dynamic'

export const GET = () => ok({
  open: openQuestions(),
  saved: all<{ options: string }>('select * from answers order by updated_at desc').map((a) => ({ ...a, options: JSON.parse(a.options) })),
})
export async function POST(req: Request) {
  const { answers } = (await req.json()) as { answers: Parameters<typeof saveAnswers>[0] }
  return ok({ requeued: saveAnswers(answers) })
}
