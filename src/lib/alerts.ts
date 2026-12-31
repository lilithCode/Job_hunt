import webpush from 'web-push'
import { allPeople } from './accounts.ts'
import { all, asNobody, asPerson, get, getSettings, readKv, run, writeKv } from './db.ts'
import { findJobs } from './search.ts'

const MINUTE = 60_000
// new jobs come in all day, so they are told together
const JOBS_EVERY = 30 * MINUTE
export type Alert = { title: string; body: string; url: string; tag: string }

// The server sends to this address, so only real push services are allowed
export const isPushService = (url: string) => {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.port && /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com|([\w-]+\.)*push\.apple\.com)$/.test(u.hostname)
  } catch { return false }
}

// made once and kept, because every browser that said yes is tied to it
export const keys = () => asNobody(() => {
  const saved = readKv<{ publicKey: string; privateKey: string }>('push')
  if (saved.publicKey && saved.privateKey) return saved as { publicKey: string; privateKey: string }
  const made = webpush.generateVAPIDKeys()
  writeKv('push', made)
  return made
})

export function subscribe(sub: unknown) {
  const s = sub as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null
  if (!s?.endpoint || s.endpoint.length > 1000 || !isPushService(s.endpoint) || !/^[\w-]{80,100}=*$/.test(s.keys?.p256dh || '') || !/^[\w-]{20,30}=*$/.test(s.keys?.auth || '')) return false
  run('insert into devices values (?, ?, ?) on conflict (endpoint) do update set sub = excluded.sub', s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys!.p256dh, auth: s.keys!.auth } }), Date.now())
  // the ten newest devices are plenty
  run('delete from devices where endpoint not in (select endpoint from devices order by added_at desc limit 10)')
  // only what happens from now on
  if (!readKv<Seen>('alerts').apps) writeKv('alerts', { apps: Date.now(), jobs: Date.now(), mail: Date.now() })
  return true
}
export const unsubscribe = (endpoint: string) => void run('delete from devices where endpoint = ?', endpoint)

type Seen = { apps: number; jobs: number; mail: number }
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const names = (list: { title: string; company: string }[]) => list.slice(0, 2).map((j) => `${j.title} at ${j.company}`).join(', ') + (list.length > 2 ? ` and ${list.length - 2} more` : '')

const REPLIES: [string, (n: number) => string][] = [
  ['offer', (n) => (n === 1 ? 'You got an offer' : `You got ${n} offers`)], ['interview', (n) => (n === 1 ? 'A company wants to talk to you' : `${n} companies want to talk to you`)],
  ['todo', (n) => `${count(n, 'company needs', 'companies need')} something from you`], ['rejected', (n) => `${count(n, 'company', 'companies')} said no`],
]
// what companies wrote back. Old emails, found right after connecting, are not news
const answers = (from: number, now: number): Alert[] => REPLIES.flatMap(([kind, title]) => {
  const list = all<{ title: string; company: string }>(`select j.title, j.company from events e join applications a on a.id = e.app_id join jobs j on j.id = a.job_id
    where e.kind = ? and e.mail_id is not null and e.added_at > ? and e.added_at <= ? and e.at > ?`, kind, from, now, now - 2 * 24 * 60 * MINUTE)
  return list.length ? [{ title: title(list.length), body: names(list), url: '/tracking', tag: kind }] : []
})

// what this person should hear about since the last time, at most one alert of each kind
export function news(now = Date.now()): Alert[] {
  const seen = { apps: now, jobs: now, mail: now, ...readKv<Seen>('alerts') }, out: Alert[] = []
  out.push(...answers(seen.mail, now))
  seen.mail = now
  const apps = all<{ status: string; title: string; company: string }>(
    `select a.status, j.title, j.company from applications a join jobs j on j.id = a.job_id where a.updated_at > ? and a.updated_at <= ? and a.status in ('applied','needs_answers','needs_you')`, seen.apps, now)
  // still sending, so wait and tell it all at once
  const busy = !getSettings().paused && get<{ n: number }>(`select count(*) n from applications where status = 'running' or (status = 'queued' and created_at > ?)`, now - 10 * MINUTE)!.n > 0
  if (apps.length && (!busy || now - seen.apps > 10 * MINUTE)) {
    const sent = apps.filter((a) => a.status === 'applied'), ask = apps.filter((a) => a.status === 'needs_answers'), you = apps.filter((a) => a.status === 'needs_you')
    if (sent.length) out.push({ title: `${count(sent.length, 'application')} sent`, body: names(sent), url: '/applications', tag: 'sent' })
    if (ask.length) out.push({ title: `${count(ask.length, 'job needs', 'jobs need')} your answers`, body: names(ask), url: '/questions', tag: 'answers' })
    if (you.length) out.push({ title: `${count(you.length, 'application needs', 'applications need')} you`, body: names(you), url: '/applications', tag: 'you' })
    seen.apps = now
  } else if (!apps.length) seen.apps = now
  if (now - seen.jobs >= JOBS_EVERY) {
    const fresh = findJobs(getSettings().search).filter((j) => !j.status && j.first_seen_at > seen.jobs && j.first_seen_at <= now)
    if (fresh.length) out.push({ title: `${count(fresh.length, 'new job')} for you`, body: names(fresh), url: '/', tag: 'jobs' })
    seen.jobs = now
  }
  writeKv('alerts', seen)
  return out
}

export async function send(alert: Alert) {
  const vapidDetails = { subject: `https://${process.env.JOB_HUNT_PUBLIC || process.env.JOB_HUNT_HOST || 'localhost'}`, ...keys() }
  await Promise.all(all<{ endpoint: string; sub: string }>('select endpoint, sub from devices').map((d) =>
    webpush.sendNotification(JSON.parse(d.sub), JSON.stringify(alert), { vapidDetails, TTL: 6 * 3600, timeout: 10_000 }).catch((e) => {
      // the person turned alerts off in the browser
      if (e.statusCode === 404 || e.statusCode === 410) unsubscribe(d.endpoint)
      else console.error('push', e.statusCode || e.message)
    })))
}

const store = globalThis as unknown as { jobHuntAlerts?: boolean }
export function startAlerts() {
  if (store.jobHuntAlerts) return
  store.jobHuntAlerts = true
  setInterval(() => void (async () => {
    for (const id of allPeople()) {
      try {
        await asPerson(id, async () => { if (get('select 1 from devices limit 1')) for (const a of news()) await send(a) })
      } catch (e) { console.error('alerts', e) }
    }
  })(), MINUTE)
}
