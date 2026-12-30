import { getSettings, saveSettings } from '@/lib/db.ts'
import { ok } from '@/lib/http.ts'
import { ROLES } from '@/lib/roles.ts'
import { mine } from '@/lib/session.ts'
import { countByWindow, findJobs } from '@/lib/search.ts'
import type { Search } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'
const results = (search: Search) => ok({ search, jobs: findJobs(search), windows: countByWindow(search), roles: ROLES.map(({ id, label, query }) => ({ id, label, query })) })

export const GET = mine(() => results(getSettings().search))
export const POST = mine(async (req) => {
  const patch = (await req.json()) as Partial<Search>
  return results(saveSettings({ search: { ...getSettings().search, ...patch } }).search)
})
