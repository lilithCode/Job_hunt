import type { Ats } from './types.ts'

export type AtsLink = { ats: Ats; slug: string; jobId: string; applyUrl: string }

const UUID = '[0-9a-f]{8}-[0-9a-f-]{27}'

// turns any link to a supported hiring page into its application form link
export function parseAtsUrl(url: string): AtsLink | null {
  let m: RegExpMatchArray | null
  if ((m = url.match(/(?:boards|job-boards)\.greenhouse\.io\/embed\/job_app\?([^#]+)/i))) {
    const q = new URLSearchParams(m[1])
    const slug = q.get('for'), id = q.get('token')
    return slug && id ? greenhouse(slug, id) : null
  }
  if ((m = url.match(/(?:boards|job-boards)\.greenhouse\.io\/([\w-]+)\/jobs\/(\d+)/i))) return greenhouse(m[1], m[2])
  if ((m = url.match(new RegExp(`jobs\\.lever\\.co/([\\w.&%-]+)/(${UUID})`, 'i')))) {
    return { ats: 'lever', slug: m[1], jobId: m[2], applyUrl: `https://jobs.lever.co/${m[1]}/${m[2]}/apply` }
  }
  if ((m = url.match(new RegExp(`jobs\\.ashbyhq\\.com/([\\w.%-]+)/(${UUID})`, 'i')))) {
    return { ats: 'ashby', slug: decodeURIComponent(m[1]), jobId: m[2], applyUrl: `https://jobs.ashbyhq.com/${m[1]}/${m[2]}/application` }
  }
  if ((m = url.match(/apply\.workable\.com\/([\w-]+)\/j\/(\w+)/i))) {
    return { ats: 'workable', slug: m[1], jobId: m[2], applyUrl: `https://apply.workable.com/${m[1]}/j/${m[2]}/apply/` }
  }
  return null
}

const greenhouse = (slug: string, id: string): AtsLink => ({
  ats: 'greenhouse', slug, jobId: id, applyUrl: `https://job-boards.greenhouse.io/embed/job_app?for=${slug}&token=${id}`,
})

// company pages mentioned anywhere in a text
export function boardsIn(text: string): { ats: Ats; slug: string }[] {
  const out = new Map<string, { ats: Ats; slug: string }>()
  const add = (ats: Ats, slug: string) => {
    if (!/^(embed|api|j|jobs|www)$/i.test(slug)) out.set(`${ats}/${slug.toLowerCase()}`, { ats, slug })
  }
  for (const m of text.matchAll(/(?:boards|job-boards)\.greenhouse\.io\/(?:embed\/job_(?:app|board)\?for=)?([\w-]+)/gi)) add('greenhouse', m[1])
  for (const m of text.matchAll(/jobs\.lever\.co\/([\w.-]+)/gi)) add('lever', m[1])
  for (const m of text.matchAll(/jobs\.ashbyhq\.com\/([\w.-]+)/gi)) add('ashby', m[1])
  for (const m of text.matchAll(/apply\.workable\.com\/([\w-]+)/gi)) add('workable', m[1])
  return [...out.values()]
}

// job sites that turn away automated browsers, so their pages open in the person's own browser
export const blocksTools = (url: string) => {
  try { return /(^|\.)(himalayas\.app|jobicy\.com)$/i.test(new URL(url).hostname) } catch { return false }
}

// sites that ban automated use, so the app only ever links to them
export const isOffLimits = (url: string) => {
  try { return /(^|\.)(linkedin|indeed|glassdoor)\.[a-z.]+$/i.test(new URL(url).hostname) } catch { return false }
}

// opens in the person's own browser. A server has no screen, so there every job does
export const opensOutside = (url: string) => !!process.env.JOB_HUNT_SERVER || isOffLimits(url) || blocksTools(url)
