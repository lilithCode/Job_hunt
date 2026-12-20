import { ok } from '@/lib/http.ts'
import { refresh } from '@/lib/sources/index.ts'

export function POST() {
  refresh(true).catch((e) => console.error('refresh', e))
  return ok()
}
