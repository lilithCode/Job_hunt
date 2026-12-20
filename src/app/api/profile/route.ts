import { EMPTY_PROFILE } from '@/lib/defaults.ts'
import { getProfile, saveProfile } from '@/lib/db.ts'
import { COUNTRIES } from '@/lib/countries.ts'
import { listDocs } from '@/lib/docs.ts'
import { ok } from '@/lib/http.ts'
import type { Profile } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'

export const GET = () => ok({ profile: getProfile(), docs: listDocs(), countries: COUNTRIES })
export async function PUT(req: Request) {
  const body = (await req.json()) as Record<string, unknown>
  // keep only known fields
  const next = Object.fromEntries(Object.keys(EMPTY_PROFILE).filter((k) => k in body).map((k) => [k, body[k]]))
  saveProfile({ ...getProfile(), ...next } as Profile)
  return ok()
}
