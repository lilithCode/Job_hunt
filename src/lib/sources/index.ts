import companies from '../../data/companies.json' with { type: 'json' }
import { all, asNobody, get, run, transaction } from '../db.ts'
import { usedJobs, wanted } from '../people.ts'
import { levelOf, minYears } from '../classify.ts'
import { rolesOf } from '../roles.ts'
import { dupeKey, htmlToText } from '../text.ts'
import { stopped } from '../usage.ts'
import type { Ats, RawJob } from '../types.ts'
import { FEEDS } from './feeds.ts'
import { getGreenhouseJob, READERS } from './boards.ts'
import { HttpError, isTemporaryFailure, sleep } from './http.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const KEEP_DAYS = 45
// how often each kind of company page is read, and how many at the same time
export const PACE: Record<Ats, { every: number; lanes: number; wait: number }> = {
  greenhouse: { every: 5, lanes: 5, wait: 0 },
  lever: { every: 5, lanes: 4, wait: 100 },
  ashby: { every: 5, lanes: 5, wait: 0 },
  workable: { every: 240, lanes: 1, wait: 3000 },
}

const tidyPlace = (s: string) => [...new Set(s.split(/\s*[,;]\s*/).filter((x) => x && !/^n\/?a$/i.test(x)))].join(', ').slice(0, 300)

export function saveJobs(jobs: RawJob[]) {
  const now = Date.now(), oldest = now - KEEP_DAYS * DAY
  let added = 0
  transaction(() => {
    for (const j of jobs) {
      if (!j.title || !j.url || !(j.postedAt > oldest)) continue
      const roles = rolesOf(j.title)
      // the text is only kept for jobs someone is likely to open
      const text = roles.length ? j.description || '' : ''
      const r = run(
        `insert into jobs (source, source_id, dupe_key, title, company, location, remote, url, apply_url, ats, publisher, description, salary, posted_at, date_only, first_seen_at, roles, level, min_years)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (source, source_id) do nothing`,
        j.source, j.sourceId, dupeKey(j.company, j.title), j.title, j.company, tidyPlace(j.location), j.remote ? 1 : 0, j.url, j.applyUrl || '', j.ats || '', j.publisher || '',
        text, j.salary || '', Math.min(j.postedAt, now), j.dateOnly ? 1 : 0, now, roles.length ? `,${roles.join(',')},` : '', levelOf(j.title), text ? minYears(text) : null,
      )
      added += Number(r.changes)
    }
  })
  return added
}

const mark = (name: string, found: number, error = '') =>
  run(`insert into sources values (?, ?, ?, ?) on conflict (name) do update set checked_at = excluded.checked_at, found = excluded.found, error = excluded.error`, name, Date.now(), found, error)

const addCompany = (ats: string, slug: string, name: string, origin: string, missing = 0) =>
  run('insert into companies (ats, slug, name, origin, missing) values (?, ?, ?, ?, ?) on conflict do nothing', ats, slug, name, origin, missing)

async function readFeeds() {
  // Keep the Himalayas source link separate from a supported employer apply URL.
  run(`update jobs set url = source_id where source = 'himalayas' and source_id like 'https://himalayas.app/%' and url != source_id`)
  const s = wanted()
  const last = new Map(all<{ name: string; checked_at: number; error: string }>('select name, checked_at, error from sources').map((r) => [r.name, r]))
  await Promise.all(FEEDS.map(async (f) => {
    const previous = last.get(f.id)
    // Retry old generic network failures once with the detailed error handling, and JSearch's retired route once with /search-v2.
    const legacyNetworkFailure = previous?.error === 'Could not be reached. It will be tried again.'
    const retiredJSearchRoute = f.id === 'jsearch' && previous?.error.includes('answered 404')
    if (legacyNetworkFailure || retiredJSearchRoute) {
      run('update sources set checked_at = 0 where name = ?', f.id)
      if (previous) previous.checked_at = 0
    }
    const waitMinutes = previous?.error && isTemporaryFailure(previous.error) ? (f.retryEvery ?? Math.min(f.every, 15)) : f.every
    if (Date.now() - (previous?.checked_at || 0) < waitMinutes * MINUTE) return
    if (f.id === 'jsearch' && !s.rapidApiKey) return
    try {
      const { jobs, boards } = await f.fetch(s)
      saveJobs(jobs)
      for (const b of boards || []) addCompany(b.ats, b.slug, b.slug, 'found')
      mark(f.id, jobs.length)
    } catch (e) {
      mark(f.id, 0, e instanceof HttpError ? e.message : e instanceof Error ? e.message : 'Temporary network failure; it will be retried.')
    }
  }))
}

type Company = { ats: Ats; slug: string; name: string; origin: string; etag?: string }

async function readBoard(c: Company) {
  try {
    const { name, jobs, etag, same } = await READERS[c.ats](c.slug, c.name, c.etag)
    if (same) {
      run('update companies set checked_at = ? where ats = ? and slug = ?', Date.now(), c.ats, c.slug)
      return
    }
    saveJobs(jobs)
    // a job that left the company page is closed
    if (jobs.length) {
      const live = new Set(jobs.map((j) => j.sourceId))
      for (const j of all<{ id: number; source_id: string }>(`select id, source_id from jobs where source = ? and closed = 0 and source_id like ? || '/%'`, c.ats, c.slug)) {
        if (!live.has(j.source_id)) run('update jobs set closed = 1, closed_at = ? where id = ? and closed = 0', Date.now(), j.id)
      }
    }
    // saved last, so a read that stopped halfway is done again in full
    run('update companies set checked_at = ?, missing = 0, name = ?, etag = ? where ats = ? and slug = ?', Date.now(), name || c.name, etag || '', c.ats, c.slug)
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) run('update companies set checked_at = ?, missing = 1 where ats = ? and slug = ?', Date.now(), c.ats, c.slug)
    // too many requests: leave the rest of this site for the next round
    if (e instanceof HttpError && e.status === 429) throw e
  }
}

async function readBoards() {
  await Promise.all((Object.keys(PACE) as Ats[]).map(async (ats) => {
    const { every, lanes, wait } = PACE[ats]
    const due = all<Company>('select * from companies where ats = ? and missing = 0 and checked_at < ? order by checked_at', ats, Date.now() - every * MINUTE)
    if (!due.length) return
    let error = ''
    await Promise.all(Array.from({ length: lanes }, async () => {
      for (let c = due.shift(); c; c = due.shift()) {
        try { await readBoard(c) } catch { error = 'Asked us to slow down. The rest will be read next time.'; due.length = 0 }
        if (wait) await sleep(wait)
      }
    }))
    mark(ats, get<{ n: number }>('select count(*) n from jobs where source = ? and closed = 0', ats)!.n, error)
  }))
}

// reads one company page now, adding it to the list when it is new
export async function readCompany(ats: Ats, slug: string, name = slug) {
  addCompany(ats, slug, name, 'found')
  await readBoard({ ats, slug, name, origin: 'found' }).catch(() => {})
}

const LEGAL = /^(inc|llc|ltd|limited|gmbh|corp|corporation|co|sa|plc|bv|ag|pty|group|technologies|technology|labs?|io|hq)$/

// names a company's hiring page might have, like softwaremind or software-mind for "Software Mind"
export function slugsFor(company: string, hints: string[] = []) {
  const words = company.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean)
  const core = words.filter((w) => !LEGAL.test(w))
  return [...new Set([...hints, words.join(''), words.join('-'), core.join(''), core.join('-')].map((s) => s.toLowerCase()).filter((s) => s.length > 2))].slice(0, 4)
}

// looks for a company's own hiring page under each likely name, and reads it when found
export async function lookUpCompany(company: string, hints: string[] = [], systems: Ats[] = ['greenhouse', 'ashby', 'lever']) {
  const found: { ats: Ats; slug: string }[] = []
  for (const slug of slugsFor(company, hints)) {
    for (const ats of systems) {
      const known = get<{ slug: string; missing: number }>('select slug, missing from companies where ats = ? and slug = ? collate nocase', ats, slug)
      if (known) { if (!known.missing) found.push({ ats, slug: known.slug }); continue }
      try {
        const { jobs } = await READERS[ats](slug, company)
        addCompany(ats, slug, company, 'found', jobs.length ? 0 : 1)
        if (jobs.length) { saveJobs(jobs); found.push({ ats, slug }) }
      } catch (e) {
        // only a clear "not here" is remembered, anything else is tried again later
        if (e instanceof HttpError && e.status === 404) addCompany(ats, slug, company, 'found', 1)
      }
    }
  }
  return found
}

const himalayasSlug = (url: string) => url.match(/himalayas\.app\/companies\/([\w-]+)\//)?.[1]

export { himalayasSlug }

// Greenhouse lists have no job text, so read it for the jobs that match the current search
async function readDetails() {
  const { roles } = wanted().search
  if (!roles.length) return
  const todo = all<{ id: number; source_id: string }>(
    `select id, source_id from jobs where source = 'greenhouse' and detailed = 0 and closed = 0 and level != 'senior'
     and (${roles.map(() => `roles like '%,' || ? || ',%'`).join(' or ')}) order by posted_at desc limit 400`, ...roles)
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let j = todo.shift(); j; j = todo.shift()) {
      try { saveDetails(j.id, (await getGreenhouseJob(j.source_id)).content) } catch { /* tried again on the next round */ }
    }
  }))
}

export function saveDetails(id: number, html: string) {
  const text = htmlToText(html)
  run('update jobs set description = ?, min_years = ?, detailed = 1 where id = ?', text, minYears(text), id)
}

const state = globalThis as unknown as { jobHuntReading?: Promise<void>; levelsChecked?: boolean; cleanedAt?: number; forcedAt?: number }

// once per start, so saved jobs follow the current level rules
function checkLevels() {
  if (state.levelsChecked) return
  state.levelsChecked = true
  transaction(() => {
    for (const j of all<{ id: number; title: string; level: string }>('select id, title, level from jobs where closed = 0')) {
      const level = levelOf(j.title)
      if (level !== j.level) run('update jobs set level = ? where id = ?', level, j.id)
    }
  })
}

export function refresh(force = false): Promise<void> {
  if (stopped()) return Promise.resolve()
  return (state.jobHuntReading ??= asNobody(async () => {
    checkLevels()
    const known = get<{ n: number }>(`select count(*) n from companies where origin = 'list'`)!.n
    if (known < companies.length) transaction(() => { for (const [ats, slug, name] of companies) addCompany(ats, slug, name, 'list') })
    // a manual refresh may read company pages again early, but not every time someone presses it
    if (force && Date.now() - (state.forcedAt || 0) > 3 * MINUTE) {
      state.forcedAt = Date.now()
      run(`update companies set checked_at = 0 where ats != 'workable' and checked_at < ?`, Date.now() - MINUTE)
    }
    await Promise.all([readFeeds(), readBoards()])
    // job board posts found on a company's own page become ready to send
    await (await import('../apply/find.ts')).resolveBoardJobs()
    await readDetails()
    cleanUp()
  }).finally(() => { state.jobHuntReading = undefined }))
}

// once a day, old jobs nobody applied to
function cleanUp() {
  if (Date.now() - (state.cleanedAt || 0) < DAY) return
  state.cleanedAt = Date.now()
  const used = usedJobs()
  transaction(() => {
    for (const j of all<{ id: number }>('select id from jobs where posted_at < ?', Date.now() - KEEP_DAYS * DAY)) if (!used.has(j.id)) run('delete from jobs where id = ?', j.id)
  })
}

export const isRefreshing = () => !!state.jobHuntReading
