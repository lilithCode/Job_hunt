import { XMLParser } from 'fast-xml-parser'
import type { RawJob, Settings } from '../types.ts'
import { boardsIn, parseAtsUrl } from '../ats.ts'
import { ROLES } from '../roles.ts'
import { decode, htmlToText } from '../text.ts'
import { getJson, getText, sleep } from './http.ts'

export type Found = { jobs: RawJob[]; boards?: { ats: string; slug: string }[] }
export type Feed = {
  id: string
  label: string
  home: string
  // shortest wait between reads, in minutes. Some sites ask for this in their terms
  every: number
  // Some providers' limits or cache windows require failed reads to wait the normal interval.
  retryEvery?: number
  fetch: (s: Settings) => Promise<Found>
}

type Any = Record<string, any>
const utc = (s: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z')
const money = (min?: number, max?: number, cur = 'USD', per = '') =>
  min || max ? `${cur} ${[min, max].filter(Boolean).map((n) => Number(n).toLocaleString('en')).join(' to ')}${per ? ` ${per}` : ''}` : ''

const remoteok: Feed = {
  id: 'remoteok', label: 'Remote OK', home: 'https://remoteok.com', every: 15,
  fetch: async () => {
    const rows = (await getJson<Any[]>('https://remoteok.com/api')).filter((r) => r.position)
    return { jobs: rows.map((r) => ({
      source: 'remoteok', sourceId: String(r.id), title: decode(r.position), company: decode(r.company || ''), location: r.location || 'Remote',
      remote: true, url: r.url, description: htmlToText(r.description || ''), salary: money(r.salary_min, r.salary_max), postedAt: r.epoch * 1000,
    })) }
  },
}

const remotive: Feed = {
  id: 'remotive', label: 'Remotive', home: 'https://remotive.com', every: 360, retryEvery: 360,
  fetch: async () => {
    const { jobs } = await getJson<{ jobs: Any[] }>('https://remotive.com/api/remote-jobs')
    return { jobs: jobs.map((r) => ({
      source: 'remotive', sourceId: String(r.id), title: r.title, company: r.company_name, location: r.candidate_required_location || 'Remote',
      remote: true, url: r.url, description: htmlToText(r.description), salary: r.salary || '', postedAt: utc(r.publication_date),
    })) }
  },
}

const jobicy: Feed = {
  id: 'jobicy', label: 'Jobicy', home: 'https://jobicy.com', every: 60,
  fetch: async () => {
    const { jobs } = await getJson<{ jobs: Any[] }>('https://jobicy.com/api/v2/remote-jobs?count=100')
    return { jobs: jobs.map((r) => ({
      source: 'jobicy', sourceId: String(r.id), title: decode(r.jobTitle), company: decode(r.companyName), location: r.jobGeo || 'Remote',
      remote: true, url: r.url, description: htmlToText(r.jobDescription || r.jobExcerpt || ''),
      salary: money(r.salaryMin, r.salaryMax, r.salaryCurrency, r.salaryPeriod), postedAt: utc(r.pubDate),
    })) }
  },
}

const arbeitnow: Feed = {
  id: 'arbeitnow', label: 'Arbeitnow', home: 'https://www.arbeitnow.com', every: 60,
  fetch: async () => {
    const { data } = await getJson<{ data: Any[] }>('https://www.arbeitnow.com/api/job-board-api')
    return { jobs: data.map((r) => ({
      source: 'arbeitnow', sourceId: r.slug, title: r.title, company: r.company_name, location: r.remote ? `Remote, ${r.location}` : r.location,
      remote: !!r.remote, url: r.url, description: htmlToText(r.description), postedAt: r.created_at * 1000,
    })) }
  },
}

const himalayas: Feed = {
  id: 'himalayas', label: 'Himalayas', home: 'https://himalayas.app', every: 60, retryEvery: 60,
  fetch: async () => {
    const base = 'https://himalayas.app/jobs/api'
    const rows: Any[] = []
    let cursor = ''
    // Read at most the 100 newest feed entries. Search filters are applied locally.
    for (let page = 0; page < 5; page++) {
      const u = new URL(base)
      u.searchParams.set('limit', '20')
      if (cursor) u.searchParams.set('cursor', cursor)
      const result = await getJson<{ jobs?: Any[]; nextCursor?: string }>(u.toString())
      rows.push(...(result.jobs || []))
      if (!result.nextCursor || !result.jobs?.length) break
      cursor = result.nextCursor
      await sleep(300)
    }
    return { jobs: rows.map((r) => {
      const apply = parseAtsUrl(r.applicationLink || '')
      return {
        source: 'himalayas', sourceId: String(r.guid || r.applicationLink), title: r.title, company: r.companyName,
        location: r.locationRestrictions?.length ? r.locationRestrictions.map((x: any) => x.name || x).join(', ') : 'Worldwide',
        remote: true, url: r.guid || r.applicationLink, applyUrl: r.applicationLink || apply?.applyUrl, ats: apply?.ats,
        description: htmlToText(r.description || r.excerpt || ''),
        salary: money(r.minSalary, r.maxSalary, r.currency, r.salaryPeriod), postedAt: r.pubDate * 1000,
      }
    }) }
  },
}

const wwr: Feed = {
  id: 'wwr', label: 'We Work Remotely', home: 'https://weworkremotely.com', every: 60,
  fetch: async () => {
    const xml = new XMLParser({ ignoreAttributes: true, processEntities: false, isArray: (n) => n === 'item' })
    const files = ['remote-jobs', 'categories/remote-programming-jobs', 'categories/remote-front-end-programming-jobs', 'categories/remote-back-end-programming-jobs']
    const pages = await Promise.all(files.map((f) => getText(`https://weworkremotely.com/${f}.rss`)))
    const jobs = pages.flatMap((p) => (xml.parse(p).rss.channel.item || []) as Any[]).map((r): RawJob => {
      const head = decode(String(r.title)), cut = head.indexOf(': ')
      return {
        source: 'wwr', sourceId: String(r.guid || r.link), title: cut > 0 ? head.slice(cut + 2) : head, company: cut > 0 ? head.slice(0, cut) : '',
        location: [r.region, decode(String(r.country || '')).replace(/[^\x20-\x7e]/g, '')].filter(Boolean).join(', ') || 'Remote',
        remote: true, url: decode(String(r.link)).split('?')[0], description: htmlToText(decode(String(r.description || ''))), postedAt: Date.parse(r.pubDate),
      }
    })
    return { jobs }
  },
}

const hn: Feed = {
  id: 'hn', label: 'Hacker News hiring', home: 'https://news.ycombinator.com/submitted?id=whoishiring', every: 60,
  fetch: async () => {
    const { hits } = await getJson<{ hits: Any[] }>('https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=9')
    const threads = hits.filter((h) => /who is hiring/i.test(h.title)).slice(0, 2)
    const trees = await Promise.all(threads.map((h) => getJson<{ children: Any[] }>(`https://hn.algolia.com/api/v1/items/${h.objectID}`)))
    const posts = trees.flatMap((t) => t.children).filter((c) => c.text)
    const jobs: RawJob[] = []
    for (const c of posts) {
      const text = htmlToText(c.text)
      const parts = text.split('\n')[0].split(/\s*\|\s*/).map((p) => p.trim())
      if (parts.length < 3) continue
      const company = parts[0].replace(/\(?https?:\S+\)?/g, '').trim()
      const title = parts.slice(1).find((p) => /engineer|developer|scientist|designer|full.?stack|front.?end|back.?end|intern|devops|data|founding/i.test(p))
      if (!title || !company || company.length > 60 || title.length > 140) continue
      const where = parts.slice(1).filter((p) => p !== title && !/^https?:|\$|€|full.?time|part.?time|visa|contract/i.test(p)).join(', ')
      const ats = parseAtsUrl(c.text.replace(/&#x2F;/g, '/'))
      jobs.push({
        source: 'hn', sourceId: String(c.id), title, company, location: where.slice(0, 120), remote: /\bremote\b/i.test(parts.join(' ')),
        url: `https://news.ycombinator.com/item?id=${c.id}`, applyUrl: ats?.applyUrl, ats: ats?.ats, description: text, postedAt: Date.parse(c.created_at),
      })
    }
    return { jobs, boards: boardsIn(posts.map((c) => c.text.replace(/&#x2F;/g, '/')).join('\n')) }
  },
}

// LinkedIn, Indeed and Glassdoor posts through a search API. The free plan allows about 200 reads a month
const jsearch: Feed = {
  id: 'jsearch', label: 'JSearch (Google Jobs)', home: 'https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch', every: 240, retryEvery: 240,
  fetch: async (s) => {
    if (!s.rapidApiKey) return { jobs: [] }
    const words = [...ROLES.filter((r) => s.search.roles.includes(r.id)).map((r) => r.query), ...s.search.keywords]
    // one role per read to stay inside the free plan, moving to the next role each time
    const query = words[Math.floor(Date.now() / (240 * 60_000)) % Math.max(1, words.length)] || 'software engineer'
    const u = `https://jsearch.p.rapidapi.com/search-v2?query=${encodeURIComponent(query + ' remote')}&num_pages=1&date_posted=today&work_from_home=true`
    const { data } = await getJson<{ data: Any[] | { jobs?: Any[] } }>(u, { 'x-rapidapi-key': s.rapidApiKey, 'x-rapidapi-host': 'jsearch.p.rapidapi.com' })
    const rows = Array.isArray(data) ? data : data?.jobs || []
    return { jobs: rows.map((r) => {
      const links: string[] = [r.job_apply_link, ...(r.apply_options || []).map((o: Any) => o.apply_link)].filter(Boolean)
      const ats = links.map(parseAtsUrl).find(Boolean)
      return {
        source: 'jsearch', sourceId: r.job_id, title: r.job_title, company: r.employer_name || '', publisher: r.job_publisher || '',
        location: [r.job_is_remote ? 'Remote' : '', r.job_city, r.job_country].filter(Boolean).join(', '), remote: !!r.job_is_remote,
        url: r.job_apply_link, applyUrl: ats?.applyUrl, ats: ats?.ats, description: htmlToText(r.job_description || ''),
        salary: money(r.job_min_salary, r.job_max_salary, r.job_salary_currency || '', r.job_salary_period || ''),
        postedAt: r.job_posted_at_timestamp ? r.job_posted_at_timestamp * 1000 : Date.parse(r.job_posted_at_datetime_utc || ''),
      }
    }) }
  },
}

export const FEEDS: Feed[] = [jsearch, wwr, remoteok, remotive, himalayas, jobicy, arbeitnow, hn]
