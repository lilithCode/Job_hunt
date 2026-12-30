import { all, getProfile, getSettings } from './db.ts'
import { countriesIn } from './countries.ts'
import { regionFit } from './classify.ts'
import { isOffLimits, opensOutside } from './ats.ts'
import { norm } from './text.ts'
import type { AppStatus, Job, RegionFit, Search } from './types.ts'

const MINUTE = 60_000

// hand: LinkedIn and Indeed, never sent by the app. outside: opens in the person's own browser. limited: past the limit per company
export type Match = Omit<Job, 'description'> & { region: RegionFit; status: AppStatus | null; app_id: number | null; hand: boolean; outside: boolean; limited: boolean }

const COLUMNS = `j.id, j.source, j.source_id, j.dupe_key, j.title, j.company, j.location, j.remote, j.url, j.apply_url, j.ats, j.publisher,
  j.salary, j.posted_at, j.date_only, j.first_seen_at, j.roles, j.level, j.min_years, j.closed, j.looked_at, j.same_as, a.status, a.id app_id`

// newest first, one row per job even when several sites list it
export function findJobs(s: Search, withTime = true): Match[] {
  // a job board copy is dropped when the company's own post is known, open or not
  const where = ['j.closed = 0', `(j.ats != '' or (j.same_as is null and not exists (select 1 from jobs k where k.dupe_key = j.dupe_key and k.ats != '')))`], params: (string | number)[] = []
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
  const off = getSettings().offSources
  if (off.length) { where.push(`j.source not in (${off.map(() => '?').join(',')})`); params.push(...off) }
  if (s.remoteOnly) where.push('j.remote = 1')
  else if (s.onsiteCities?.length) {
    where.push(`(j.remote = 1 or ${s.onsiteCities.map(() => `lower(j.location) like '%' || lower(?) || '%'`).join(' or ')})`)
    params.push(...s.onsiteCities)
  }

  const rows = all<Omit<Match, 'region' | 'hand' | 'outside' | 'limited'>>(
    `select ${COLUMNS} from jobs j left join applications a on a.job_id = j.id where ${where.join(' and ')} order by j.posted_at desc`, ...params)

  const regions = getProfile().openRegions
  const best = new Map<string, Match>()
  for (const row of rows) {
    const region = regionFit(row.location, regions)
    const onsiteCity = s.onsiteCities?.some((city) => city && row.location.toLowerCase().includes(city.toLowerCase()))
    if (region === 'closed' && !s.includeClosedRegions && !onsiteCity) continue
    const link = row.apply_url || row.url
    const m = { ...row, region, hand: isOffLimits(link), outside: opensOutside(link), limited: false }
    // one role posted for several countries is applied to once
    const key = m.ats ? `${norm(m.company)}|${norm(baseTitle(m.title))}` : m.dupe_key
    const old = best.get(key)
    if (!old || rank(m) > rank(old)) best.set(key, m)
  }
  const list = [...best.values()].sort((a, b) => b.posted_at - a.posted_at)

  // the newest jobs at each company take its places, so the count on the button is what really goes out
  const st = getSettings()
  const used = new Map(all<{ c: string; n: number }>(
    `select lower(j.company) c, count(*) n from applications a join jobs j on j.id = a.job_id where a.status in ('queued','running','applied','needs_answers','needs_you') and a.created_at > ? group by 1`,
    Date.now() - st.perCompanyDays * DAY).map((r) => [r.c, r.n]))
  for (const m of list) {
    if (!m.ats || m.status) continue
    const c = m.company.toLowerCase(), n = used.get(c) || 0
    if (st.perCompany && n >= st.perCompany) m.limited = true
    else used.set(c, n + 1)
  }
  return list
}

const DAY = 86_400_000
const rank = (m: Match) => (m.status ? 4 : 0) + (m.ats ? 2 : 0) + (m.region === 'open' ? 1 : 0)

// "LLM Engineer (Remote - Turkey)" and "LLM Engineer (Remote - Greece)" are one role
export const baseTitle = (title: string) =>
  title.replace(/\s*[([][^)\]]*[)\]]\s*$/, (m) => (/remote|hybrid|on-?site|office|\b(us|uk|eu|emea|apac|latam)\b/i.test(m) || countriesIn(m).length ? '' : m)).trim() || title

// how many matches fall in each time window, for the bars on the home page
export const WINDOWS = [15, 60, 360, 1440, 4320, 10080, 0]
export function countByWindow(s: Search) {
  const now = Date.now()
  const jobs = findJobs(s, false)
  return WINDOWS.map((w) => {
    const inside = w ? jobs.filter((j) => j.posted_at >= now - w * MINUTE) : jobs
    return { within: w, count: inside.length, ready: inside.filter((j) => j.ats && !j.status && !j.limited).length }
  })
}
