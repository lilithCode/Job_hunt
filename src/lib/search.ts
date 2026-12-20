import { all, getProfile } from './db.ts'
import { regionFit } from './classify.ts'
import { blocksTools, isOffLimits } from './ats.ts'
import { norm } from './text.ts'
import type { AppStatus, Job, RegionFit, Search } from './types.ts'

const MINUTE = 60_000

// hand: LinkedIn and Indeed, never sent by the app. outside: opens in the person's own browser
export type Match = Omit<Job, 'description'> & { region: RegionFit; status: AppStatus | null; hand: boolean; outside: boolean }

const COLUMNS = `j.id, j.source, j.source_id, j.dupe_key, j.title, j.company, j.location, j.remote, j.url, j.apply_url, j.ats, j.publisher,
  j.salary, j.posted_at, j.date_only, j.first_seen_at, j.roles, j.level, j.min_years, j.closed, a.status`

// newest first, one row per job even when several sites list it
export function findJobs(s: Search, withTime = true): Match[] {
  // a job board copy is dropped when the company's own post is known, open or not
  const where = ['j.closed = 0', `(j.ats != '' or not exists (select 1 from jobs k where k.dupe_key = j.dupe_key and k.ats != ''))`], params: (string | number)[] = []
  const wanted = [...s.roles.map((r) => `j.roles like '%,' || ? || ',%'`), ...s.keywords.map(() => `j.title like '%' || ? || '%'`)]
  if (!wanted.length) return []
  where.push(`(${wanted.join(' or ')})`)
  params.push(...s.roles, ...s.keywords)
  if (withTime && s.within) {
    where.push('j.posted_at >= ?')
    params.push(Date.now() - s.within * MINUTE)
  }
  where.push(`j.level in (${s.levels.map(() => '?').join(',') || "''"})`)
  params.push(...s.levels)
  if (s.maxYears !== null) {
    where.push('(j.min_years is null or j.min_years <= ?)')
    params.push(s.maxYears)
  }
  if (s.remoteOnly) where.push('j.remote = 1')
  if (s.autoOnly) where.push("j.ats != ''")

  const rows = all<Omit<Match, 'region' | 'hand' | 'outside'>>(
    `select ${COLUMNS} from jobs j left join applications a on a.job_id = j.id where ${where.join(' and ')} order by j.posted_at desc`, ...params)

  const regions = getProfile().openRegions
  const best = new Map<string, Match>()
  for (const row of rows) {
    const region = regionFit(row.location, regions)
    if (region === 'closed' && !s.includeClosedRegions) continue
    const link = row.apply_url || row.url
    const m = { ...row, region, hand: isOffLimits(link), outside: isOffLimits(link) || blocksTools(link) }
    // the same title at the same company in two cities is two jobs
    const key = m.ats ? `${m.dupe_key}|${norm(m.location)}` : m.dupe_key
    const old = best.get(key)
    if (!old || rank(m) > rank(old)) best.set(key, m)
  }
  return [...best.values()].sort((a, b) => b.posted_at - a.posted_at)
}

const rank = (m: Match) => (m.status ? 4 : 0) + (m.ats ? 2 : 0)

// how many matches fall in each time window, for the bars on the home page
export const WINDOWS = [15, 60, 360, 1440, 4320, 10080, 0]
export function countByWindow(s: Search) {
  const now = Date.now()
  const jobs = findJobs(s, false)
  return WINDOWS.map((w) => ({ within: w, count: w ? jobs.filter((j) => j.posted_at >= now - w * MINUTE).length : jobs.length }))
}
