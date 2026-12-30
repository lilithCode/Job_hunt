import type { Ats, RawJob } from '../types.ts'
import { htmlToText } from '../text.ts'
import { getChanged, getJson } from './http.ts'

type Any = Record<string, any>
// same: the page has not changed since the read that gave this etag
type Reader = (slug: string, name: string, etag?: string) => Promise<{ name: string; jobs: RawJob[]; etag?: string; same?: boolean }>

const greenhouse: Reader = async (slug, name, old) => {
  const { data, etag } = await getChanged<{ jobs: Any[] }>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`, old)
  if (!data) return { name, jobs: [], etag, same: true }
  const { jobs } = data
  return { name: jobs[0]?.company_name || name, etag, jobs: jobs.map((r) => ({
    source: 'greenhouse', sourceId: `${slug}/${r.id}`, title: r.title.trim(), company: name || r.company_name || slug, location: r.location?.name || '',
    remote: /remote/i.test(r.location?.name || ''), url: r.absolute_url, ats: 'greenhouse',
    applyUrl: `https://job-boards.greenhouse.io/embed/job_app?for=${slug}&token=${r.id}`, postedAt: Date.parse(r.first_published || r.updated_at),
  })) }
}

const lever: Reader = async (slug, name, old) => {
  const { data: rows, etag } = await getChanged<Any[]>(`https://api.lever.co/v0/postings/${slug}?mode=json`, old)
  if (!rows) return { name, jobs: [], etag, same: true }
  return { name, etag, jobs: rows.map((r) => ({
    source: 'lever', sourceId: `${slug}/${r.id}`, title: r.text.trim(), company: name, ats: 'lever',
    location: [r.workplaceType === 'remote' ? 'Remote' : '', ...(r.categories?.allLocations || [r.categories?.location])].filter(Boolean).join(', '),
    remote: r.workplaceType === 'remote', url: r.hostedUrl, applyUrl: r.applyUrl,
    description: [r.descriptionPlain, ...(r.lists || []).map((l: Any) => `${l.text}\n${htmlToText(l.content)}`), r.additionalPlain].filter(Boolean).join('\n\n').slice(0, 8000),
    salary: r.salaryRange ? `${r.salaryRange.currency} ${r.salaryRange.min} to ${r.salaryRange.max}` : '', postedAt: r.createdAt,
  })) }
}

const ashby: Reader = async (slug, name, old) => {
  const { data, etag } = await getChanged<{ jobs: Any[] }>(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`, old)
  if (!data) return { name, jobs: [], etag, same: true }
  const { jobs } = data
  return { name, etag, jobs: jobs.filter((r) => r.isListed !== false).map((r) => ({
    source: 'ashby', sourceId: `${slug}/${r.id}`, title: r.title.trim(), company: name, ats: 'ashby',
    location: [r.isRemote ? 'Remote' : '', r.location, ...(r.secondaryLocations || []).map((l: Any) => l.location)].filter(Boolean).join(', '),
    remote: !!r.isRemote, url: r.jobUrl, applyUrl: r.applyUrl, description: (r.descriptionPlain || '').slice(0, 8000),
    salary: r.compensation?.compensationTierSummary || '', postedAt: Date.parse(r.publishedAt),
  })) }
}

const workable: Reader = async (slug, name) => {
  const r = await getJson<{ name: string; jobs: Any[] }>(`https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`)
  return { name: r.name || name, jobs: r.jobs.map((j) => ({
    source: 'workable', sourceId: `${slug}/${j.shortcode}`, title: j.title.trim(), company: r.name || name, ats: 'workable',
    location: [j.telecommuting ? 'Remote' : '', j.city, j.country].filter(Boolean).join(', '), remote: !!j.telecommuting,
    url: j.url, applyUrl: `https://apply.workable.com/${slug}/j/${j.shortcode}/apply/`, description: htmlToText(j.description || ''),
    postedAt: Date.parse(j.published_on + 'T00:00:00Z'), dateOnly: true,
  })) }
}

export const READERS: Record<Ats, Reader> = { greenhouse, lever, ashby, workable }

export type GreenhouseQuestion = { label: string; required: boolean; description?: string; fields: { name: string; type: string; values: { label: string }[] }[] }

export const getGreenhouseJob = (sourceId: string) => {
  const [slug, id] = sourceId.split('/')
  return getJson<{ content: string; questions: GreenhouseQuestion[] }>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${id}?questions=true`)
}
