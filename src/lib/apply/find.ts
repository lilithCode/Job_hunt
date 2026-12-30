import { all, get, run } from '../db.ts'
import { wanted } from '../people.ts'
import { boardsIn, blocksTools, isOffLimits, parseAtsUrl } from '../ats.ts'
import { getText } from '../sources/http.ts'
import { himalayasSlug, lookUpCompany, readCompany, slugsFor } from '../sources/index.ts'
import { READERS } from '../sources/boards.ts'
import { norm } from '../text.ts'
import type { Ats, Job } from '../types.ts'

const words = (title: string) => new Set(norm(title).split(' ').filter((w) => w.length > 1 || /\d/.test(w)))

// "GRE | Senior Full Stack Engineer (.NET, AWS)" and "Senior Full Stack Engineer (.NET, AWS)" are the same job
export function sameTitle(a: string, b: string) {
  const x = words(a), y = words(b)
  const both = [...x].filter((w) => y.has(w)).length
  return both >= 2 && both / Math.max(x.size, y.size) >= 0.75
}

const key = (slug: string) => slug.toLowerCase().replace(/[^a-z0-9]/g, '')

const openOn = (ats: string, slug: string) =>
  all<Job>(`select * from jobs where source = ? and source_id like ? || '/%' and closed = 0 order by posted_at desc`, ats, slug)

async function boardJobs(ats: Ats, slug: string) {
  if (!openOn(ats, slug).length && !get('select 1 from companies where ats = ? and slug = ? collate nocase and missing = 1', ats, slug)) await readCompany(ats, slug)
  return openOn(ats, slug)
}

// The same job on the company's own hiring page, where the form can be filled for the person
export async function findCompanyPost(job: Job): Promise<Job | null> {
  if (job.ats) return job
  const known = get<Job>(`select * from jobs where dupe_key = ? and ats != '' and closed = 0 order by posted_at desc limit 1`, job.dupe_key)
  if (known) return known

  // a direct link in the job text or on the job page
  const description = get<{ description: string }>('select description from jobs where id = ?', job.id)?.description || ''
  const page = blocksTools(job.url) || isOffLimits(job.url) ? '' : await getText(job.url).catch(() => '')
  const text = [job.url, job.apply_url, description, page].join(' ')
  for (const link of new Set(text.match(/https?:\/\/[^\s"'<>)\]]+/g) || [])) {
    const a = parseAtsUrl(link.replaceAll('&amp;', '&'))
    if (!a) continue
    const hit = (await boardJobs(a.ats, a.slug)).find((j) => j.source_id.toLowerCase() === `${a.slug}/${a.jobId}`.toLowerCase() && sameTitle(j.title, job.title))
    if (hit) return hit
  }

  // the company's own page, found by its name. Pages of other companies on the same job page are left alone
  const hint = himalayasSlug(job.url), hints = hint ? [hint] : []
  const ours = new Set(slugsFor(job.company, hints).map(key))
  const boards = [...boardsIn(text).filter((b) => ours.has(key(b.slug))), ...(await lookUpCompany(job.company, hints, Object.keys(READERS) as Ats[]))]
  for (const b of boards) {
    const hit = (await boardJobs(b.ats, b.slug)).find((j) => sameTitle(j.title, job.title))
    if (hit) return hit
  }
  return null
}

const DAY = 86_400_000

// Job board posts that fit the search are looked up a few at a time, so the Jobs page can show the ones that are ready to send
export async function resolveBoardJobs(limit = 60) {
  const { roles, levels } = wanted().search
  if (!roles.length || !levels.length) return
  const todo = all<Job>(
    `select * from jobs where ats = '' and closed = 0 and same_as is null and looked_at < ? and level in (${levels.map(() => '?').join(',')})
     and (${roles.map(() => `roles like '%,' || ? || ',%'`).join(' or ')}) order by posted_at desc limit ?`, Date.now() - 3 * DAY, ...levels, ...roles, limit)
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      const real = isOffLimits(job.url) ? null : await findCompanyPost(job).catch(() => null)
      run('update jobs set looked_at = ?, same_as = ? where id = ?', Date.now(), real && real.id !== job.id ? real.id : null, job.id)
    }
  }))
}
