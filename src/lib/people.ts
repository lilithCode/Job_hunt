import { allPeople } from './accounts.ts'
import { all, asPerson, getSettings, serverKey } from './db.ts'
import { DEFAULT_SETTINGS } from './defaults.ts'
import { ROLES } from './roles.ts'
import type { Level, Settings } from './types.ts'

const each = <T>(fn: () => T) => allPeople().flatMap((id) => { try { return [asPerson(id, fn)] } catch { return [] } })

// what everyone together is looking for, used to read the shared job list
export function wanted(): Settings {
  const searches = each(() => getSettings().search), known = new Set(ROLES.map((r) => r.id as string))
  return {
    ...DEFAULT_SETTINGS, rapidApiKey: serverKey(),
    search: {
      ...DEFAULT_SETTINGS.search,
      roles: [...new Set(searches.flatMap((s) => s.roles))].filter((r) => known.has(r)),
      levels: [...new Set(searches.flatMap((s) => s.levels))].filter((l) => ['intern', 'junior', 'mid', 'senior'].includes(l)) as Level[],
    },
  }
}

// jobs in anyone's history are never cleaned up
export const usedJobs = () => new Set(each(() => all<{ job_id: number }>('select job_id from applications').map((a) => a.job_id)).flat())
