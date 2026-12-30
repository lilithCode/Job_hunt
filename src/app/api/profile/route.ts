import { EMPTY_PROFILE } from '@/lib/defaults.ts'
import { getProfile, saveProfile } from '@/lib/db.ts'
import { COUNTRIES } from '@/lib/countries.ts'
import { listDocs } from '@/lib/docs.ts'
import { bad, ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'
import type { Profile } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'

export const GET = mine(() => ok({ profile: getProfile(), docs: listDocs(), countries: COUNTRIES }))
export const PUT = mine(async (req) => {
  const body = (await req.json()) as Record<string, unknown>
  // keep only known fields
  const next = Object.fromEntries(Object.keys(EMPTY_PROFILE).filter((k) => k in body).map((k) => [k, body[k]]))
  if (JSON.stringify(next).length > 200_000) return bad('That is too much text for a profile.')
  saveProfile({ ...getProfile(), ...next } as Profile)
  return ok()
})
