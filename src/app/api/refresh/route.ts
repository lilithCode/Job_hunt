import { ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'
import { refresh } from '@/lib/sources/index.ts'

export const POST = mine(() => {
  refresh(true).catch((e) => console.error('refresh', e))
  return ok()
})
