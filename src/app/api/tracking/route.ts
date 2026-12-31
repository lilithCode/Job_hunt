import { get } from '@/lib/db.ts'
import { bad, ok } from '@/lib/http.ts'
import { mailState } from '@/lib/mail.ts'
import { mine } from '@/lib/session.ts'
import { placeMail, setStage, STAGES, tracking } from '@/lib/track.ts'
import type { Stage } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'

export const GET = mine((_, me) => ok({ ...tracking(), mail: { ...mailState(), allowed: !!me.owner } }))

export const POST = mine(async (req) => {
  const { id, stage, event } = (await req.json()) as { id?: number | null; stage?: Stage; event?: number }
  if (id && !get(`select 1 from applications where id = ? and status = 'applied'`, Number(id))) return bad('This application is gone.', 404)
  if (event) placeMail(Number(event), id ? Number(id) : null)
  else if (id && stage && STAGES.includes(stage)) setStage(Number(id), stage)
  else return bad('Unknown action.')
  return ok()
})
