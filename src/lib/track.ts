import { all, get, run, transaction } from './db.ts'
import { setApp } from './queue.ts'
import { baseTitle } from './search.ts'
import { norm } from './text.ts'
import type { AppEvent, Mail, Stage } from './types.ts'

const HOUR = 3_600_000
export const STAGES: Stage[] = ['applied', 'received', 'todo', 'interview', 'offer', 'rejected']

// What an email says, checked one sentence at a time. The first kind that fits wins, so a "no" beats the "thanks for applying" next to it
const SAYS: [Exclude<Stage, 'applied'>, RegExp][] = [
  ['rejected', /\b(?:not|won't|cannot|unable to|no longer) (?:\w+ ){0,4}(?:mov(?:e|ing)|proceed(?:ing)?|progress(?:ing)?|go(?:ing)?|advanc(?:e|ing)|continu(?:e|ing)|tak(?:e|ing)|pursu(?:e|ing))\b.{0,60}\b(?:forward|ahead|further|application|candidacy|process|with you)\b|\bregret to inform\b|\b(?:mov(?:e|ing)|proceed(?:ing)?|go(?:ing)?|continu(?:e|ing)|pursu(?:e|ing)|chosen|selected|decided)\b.{0,40}\b(?:other (?:candidates|applicants)|candidates (?:whose|who|that|with))\b|\b(?:not|n't) (?:been |be )?(?:selected|shortlisted|successful|a (?:good |right |strong )?(?:fit|match))\b|\b(?:position|role|job) (?:has been|is|was) (?:now )?(?:filled|closed|cancell?ed)\b|\bno longer (?:being )?(?:considered|under consideration)\b|\bleider\b.{0,120}\bnicht\b/i],
  ['offer', /\b(?:pleased|happy|excited|delighted|thrilled) to (?:offer you|extend)\b|\b(?:job offer|offer letter)\b/i],
  ['interview', /\b(?:schedule|book|arrange|set up|invite you (?:to|for)|invitation (?:to|for))\b.{0,60}\b(?:interview|call|chat|meeting|conversation)\b|\b(?:love|like|want|excited) to (?:speak|talk|chat|meet|interview)\b|\binterview (?:invitation|invite|request|confirmation|scheduled)\b|\b(?:calendly|cal)\.com\/|\bmov(?:e|ing) you (?:forward |on )?to the next\b/i],
  ['todo', /\b(?:verify|confirm) your (?:account|e-?mail|identity|application)\b|\b(?:complete|finish|finali[sz]e|submit) (?:\w+ ){0,3}(?:application|assessment|test|challenge|questionnaire|exercise)\b|\b(?:coding|technical|online|skills?) (?:test|challenge|assessment)\b|\btake[- ]home\b/i],
  ['received', /\b(?:received|reviewing) (?:\w+ ){0,3}(?:application|resume|cv|submission)\b|\bthank(?:s| you)(?: so much| very much)? for (?:\w+ ){0,3}(?:applying|application|interest|submitting)\b|\bapplication (?:has been |was |is |is now )?(?:received|submitted|sent|under review)\b|\bdanke für (?:deine|ihre|dein|ihr) (?:bewerbung|interesse)\b/i],
]
// "if there is a match we will schedule a call" is not an invitation
const MAYBE = /\b(?:if|should you|in case|unless|whether|may not|might not|selected candidates|shortlisted candidates|we(?:'ll| will) (?:reach out|contact|be in touch|get back|review))\b/i

export function readKind(m: Pick<Mail, 'subject' | 'text'>): { kind: Stage; quote: string } | null {
  // the code is for the form that is already open, it says nothing about the application
  if (/\b(?:security|verification|one[- ]time|login) code\b/i.test(m.subject)) return null
  const lines = [m.subject, ...m.text.replace(/[’‘]/g, "'").split(/(?<=[.!?])\s+|\n+/)].map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 200)
  for (const [kind, re] of SAYS) for (const line of lines) {
    const hit = re.exec(line)
    if (hit && !MAYBE.test(line.slice(0, hit.index + (kind === 'rejected' ? 0 : hit[0].length)))) return { kind, quote: line.slice(0, 300) }
  }
  return null
}

export type Sent = { id: number; title: string; company: string; status: string; created_at: number; applied_at: number | null }

export const companyKey = (name: string) => {
  const n = norm(name)
  return n.replace(/\b(?:inc|llc|ltd|limited|gmbh|ag|corp|corporation|co|com|io|plc|group|holdings?|technologies|labs?)\b/g, '').replace(/ +/g, ' ').trim() || n
}

// Which application an email is about. unsure: the company is known, but it could be any of these
export function matchMail(m: Mail, kind: Stage, sent: Sent[]): { ids: number[]; unsure: number[] } {
  const subject = ` ${norm(m.subject)} `, body = ` ${norm(m.text.slice(0, 6000))} `
  const from = ` ${norm(m.name)} ${norm(m.from.split('@')[1] || '')} `, site = (m.from.split('@')[1] || '').split('.').map((p) => p.replace(/[^a-z0-9]/gi, '').toLowerCase())
  const about = (a: Sent) => {
    if (m.at < a.created_at - HOUR) return false
    const c = companyKey(a.company)
    // names like Toast or Silver are normal words too, so inside the text they need a word like "at" before them
    return from.includes(` ${c} `) || subject.includes(` ${c} `) || site.includes(c.replace(/ /g, '')) || new RegExp(` (?:at|to|with|for|from|join|joining|the) ${c.replace(/\+/g, '\\+')} `).test(body)
  }
  const near = sent.filter(about)
  if (!near.length) return { ids: [], unsure: [] }

  // longest job name first, then it is taken out so "Software Engineer" inside a longer name doesn't count again
  const names = new Map<string, Set<number>>()
  for (const a of near) for (const t of [norm(baseTitle(a.title)), norm(a.title.split(/\s*[,(|\u2013:]|\s-\s/)[0])]) if (t.length > 3) names.set(t, (names.get(t) || new Set()).add(a.id))
  const order = [...names].sort((a, b) => b[0].length - a[0].length)
  const named = (text: string, all: boolean) => {
    const ids = new Set<number>()
    for (const [t, who] of order) {
      if (!text.includes(` ${t} `)) continue
      text = text.replaceAll(` ${t} `, ' | ')
      if (who.size === 1) { ids.add([...who][0]); if (!all) break } else if (!ids.size && !all) break
    }
    return [...ids]
  }
  // only a subject may name several jobs. A text often lists other open jobs at the end
  let ids = named(subject, true)
  if (!ids.length) ids = named(body, false)
  // an application that wasn't sent yet needs its own job name in the email
  if (ids.length) return { ids, unsure: [] }
  const out = near.filter((a) => a.status === 'applied')
  if (out.length === 1) return { ids: [out[0].id], unsure: [] }
  if (kind === 'received') {
    const same = out.filter((a) => a.applied_at && Math.abs(m.at - a.applied_at) < HOUR / 4)
    return { ids: same.length === 1 ? [same[0].id] : [], unsure: [] }
  }
  return { ids: [], unsure: out.map((a) => a.id) }
}

// where an application is now, from everything that happened to it
export function stageOf(events: Pick<AppEvent, 'kind' | 'at' | 'mail_id'>[]): Stage {
  let s: Stage = 'applied'
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    if (e.mail_id) {
      if (e.kind === 'received' && s !== 'applied' && s !== 'todo') continue
      if (s === 'offer' || (s === 'rejected' && e.kind !== 'offer' && e.kind !== 'interview')) continue
    }
    s = e.kind as Stage
  }
  return s
}

const addEvent = (app: number | null, kind: string, m: { at: number; name?: string; subject?: string; quote?: string; mail_id?: string | null; maybe?: number[] }) =>
  run('insert or ignore into events (app_id, kind, at, added_at, sender, subject, quote, mail_id, maybe) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    app, kind, m.at, Date.now(), (m.name || '').slice(0, 120), (m.subject || '').slice(0, 300), m.quote || '', m.mail_id ?? null, JSON.stringify(m.maybe || []))

// saves what an email says about an application. Any other email is forgotten
export function saveMail(m: Mail): number {
  const says = readKind(m)
  if (!says) return 0
  const { ids, unsure } = matchMail(m, says.kind, all<Sent>(`select a.id, a.status, a.created_at, a.applied_at, j.title, j.company from applications a join jobs j on j.id = a.job_id where a.status in ('applied','needs_you','needs_answers','failed')`))
  const base = { at: m.at, name: m.name || m.from, subject: m.subject, quote: says.quote }
  transaction(() => {
    for (const id of ids) {
      // the company answered, so the form was sent
      const a = get<Sent>('select * from applications where id = ?', id)!
      if (a.status !== 'applied') setApp(id, { status: 'applied', reason: '', step: '', missing: '[]', applied_at: m.at, confirmed: 1 })
      else run('update applications set confirmed = 1 where id = ?', id)
      addEvent(id, says.kind, { ...base, mail_id: `${m.id} ${id}` })
    }
    if (unsure.length) addEvent(null, says.kind, { ...base, mail_id: m.id, maybe: unsure })
  })
  return ids.length || (unsure.length ? 1 : 0)
}

export type Tracked = {
  id: number; title: string; company: string; location: string; url: string; closed: number; confirmed: number; applied_at: number
  stage: Stage; news_at: number; events: AppEvent[]
}
export type Unsure = AppEvent & { choices: { id: number; title: string; company: string }[] }

export function tracking(): { list: Tracked[]; unsure: Unsure[] } {
  const events = all<AppEvent>(`select * from events where kind != 'ignored' order by at, id`)
  const rows = all<Omit<Tracked, 'stage' | 'news_at' | 'events'>>(`select a.id, j.title, j.company, j.location, j.url, j.closed, a.confirmed, coalesce(a.applied_at, a.updated_at) applied_at
    from applications a join jobs j on j.id = a.job_id where a.status = 'applied'`)
  const list = rows.map((r) => {
    const mine = events.filter((e) => e.app_id === r.id)
    return { ...r, events: mine, stage: stageOf(mine), news_at: Math.max(r.applied_at, ...mine.map((e) => e.at)) }
  }).sort((a, b) => b.news_at - a.news_at)
  const unsure = events.filter((e) => !e.app_id).map((e) => {
    const maybe = JSON.parse(e.maybe) as number[]
    return { ...e, choices: rows.filter((r) => maybe.includes(r.id)).map(({ id, title, company }) => ({ id, title, company })) }
  }).filter((e) => e.choices.length)
  return { list, unsure }
}

export const setStage = (app: number, stage: Stage) => addEvent(app, stage, { at: Date.now() })
// the person says which job an email is about, or that it is about none of them
export const placeMail = (event: number, app: number | null) =>
  app ? run(`update events set app_id = ?, maybe = '[]' where id = ? and mail_id is not null`, app, event) : run(`update events set app_id = null, maybe = '[]', kind = 'ignored' where id = ? and mail_id is not null`, event)
