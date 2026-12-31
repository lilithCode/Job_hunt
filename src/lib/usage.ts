import { subscribe } from 'node:diagnostics_channel'
import fs from 'node:fs'
import { asNobody, asPerson, DATA_DIR, readKv, writeKv } from './db.ts'

// Counts what the free plans allow, and rests the app before a limit is reached
const DAY = 86_400_000, GB = 1e9
// net: sent from the server to the internet. hits and sent: the public Vercel link only
export type Day = { net: number; hits: number; sent: number }
export type MeterId = keyof Day
export type Usage = { days: Record<string, Day>; rest: Partial<Record<MeterId, boolean>>; told: string[]; off: boolean; boot?: string; seen?: number }

// Vercel also counts files it serves by itself, which never reach this server, so its limits stop earlier
export const LIMITS: Record<MeterId, { label: string; limit: number; stop: number; month: boolean }> = {
  net: { label: 'Oracle internet data', limit: 10_000 * GB, stop: 0.9, month: true },
  hits: { label: 'Public link requests', limit: 1_000_000, stop: 0.8, month: false },
  sent: { label: 'Public link data', limit: 100 * GB, stop: 0.8, month: false },
}
const IDS = Object.keys(LIMITS) as MeterId[]
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10)

// Oracle starts again on the 1st, Vercel looks at the last 30 days
export function used(u: Usage, id: MeterId, now = Date.now()) {
  const from = LIMITS[id].month ? `${dayOf(now).slice(0, 7)}-01` : dayOf(now - 29 * DAY)
  return Object.entries(u.days).reduce((n, [d, v]) => (d >= from ? n + v[id] : n), 0)
}
const share = (u: Usage, id: MeterId, now: number) => used(u, id, now) / LIMITS[id].limit
// a bit lower than the stop, so it doesn't switch on and off all day
const again = (id: MeterId) => LIMITS[id].stop - 0.1

export function restNow(u: Usage, now = Date.now()): Usage['rest'] {
  return Object.fromEntries(IDS.filter((id) => share(u, id, now) >= (u.rest[id] ? again(id) : LIMITS[id].stop)).map((id) => [id, true]))
}

// the day it starts again, if nothing more is used
export function backOn(u: Usage, id: MeterId, now = Date.now()) {
  for (let t = now; t < now + 32 * DAY; t += DAY) if (share(u, id, t) < again(id)) return dayOf(t)
  return dayOf(now + 32 * DAY)
}

const EMPTY: Usage = { days: {}, rest: {}, told: [], off: false }
export const load = (): Usage => asNobody(() => ({ ...EMPTY, ...readKv<Usage>('usage') }))
const save = (u: Usage) => asNobody(() => writeKv('usage', u))

type Live = { hits: number; sent: number; rest: Usage['rest']; back: string; started?: boolean }
const live = ((globalThis as unknown as { jobHuntUsage?: Live }).jobHuntUsage ??= { hits: 0, sent: 0, rest: {}, back: '' })

// everything stops for the server's own limit. For the link only visitors have to wait
export const stopped = () => !!live.rest.net
export const linkRests = () => !!(live.rest.hits || live.rest.sent)
export const restInfo = () => ({ all: stopped(), link: linkRests(), back: live.back })

// Vercel passes people on without the port, everyone else has it
export const viaLink = (host: string | null | undefined, own = process.env.JOB_HUNT_HOST) => !!own && /:\d+$/.test(own) && host === own.replace(/:\d+$/, '')
export const mustWait = (host: string | null) => stopped() || (linkRests() && viaLink(host))

// bytes this server sent since it was switched on
function network() {
  try {
    const name = fs.readFileSync('/proc/net/route', 'utf8').split('\n').map((l) => l.split('\t')).find((c) => c[1] === '00000000')?.[0]
    const line = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').find((l) => l.trim().startsWith(`${name}:`))
    return { boot: fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(), sent: Number(line!.split(':')[1].trim().split(/\s+/)[8]) }
  } catch { return null }
}
export function disk() {
  const s = fs.statfsSync(DATA_DIR)
  return { used: (s.blocks - s.bfree) * s.bsize, total: s.blocks * s.bsize, share: (s.blocks - s.bfree) / (s.blocks - s.bfree + s.bavail) }
}

// adds what happened since the last time
export function addUp(u: Usage, more: { hits: number; sent: number }, card: { boot: string; sent: number } | null, now = Date.now()): Usage {
  const d = dayOf(now), old = u.days[d] || { net: 0, hits: 0, sent: 0 }
  // the counter starts at 0 again when the server restarts. The very first time there is nothing to compare with
  const net = !card || u.seen === undefined ? 0 : card.boot === u.boot && card.sent >= u.seen ? card.sent - u.seen : card.sent
  const days = Object.fromEntries(Object.entries(u.days).filter(([k]) => k > dayOf(now - 40 * DAY)))
  days[d] = { net: old.net + net, hits: old.hits + more.hits, sent: old.sent + more.sent }
  return { ...u, days, ...(card ? { boot: card.boot, seen: card.sent } : {}) }
}

export type Note = { title: string; body: string }
const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'long', timeZone: 'UTC' })

// decides if the app rests, and what the owner should hear about it
export function check(u: Usage, now = Date.now(), full = 0): { next: Usage; notes: Note[] } {
  const rest = u.off ? {} : restNow(u, now), notes: Note[] = []
  const told = new Set(u.told)
  for (const id of IDS) {
    const { label, stop } = LIMITS[id], part = share(u, id, now)
    if (rest[id] && !u.rest[id]) notes.push({ title: id === 'net' ? 'Job Hunt stopped to stay free' : 'The public link is resting to stay free', body: `${label} reached ${Math.round(part * 100)}% of the free limit. It starts again by itself around ${nice(backOn({ ...u, rest }, id, now))}.` })
    else if (!rest[id] && u.rest[id]) notes.push({ title: id === 'net' ? 'Job Hunt started again' : 'The public link is open again', body: `${label} is back under the limit.` })
    else if (part >= stop - 0.2 && !rest[id] && !told.has(id)) { told.add(id); notes.push({ title: `${label} is at ${Math.round(part * 100)}%`, body: `At ${stop * 100}% Job Hunt rests by itself, and starts again when the free limit refills.` }) }
    if (part < stop - 0.3) told.delete(id)
  }
  if (full >= 0.9 && !told.has('disk')) { told.add('disk'); notes.push({ title: `The server disk is ${Math.round(full * 100)}% full`, body: 'Delete something on the server, or new jobs can no longer be saved.' }) }
  if (full < 0.85) told.delete('disk')
  return { next: { ...u, rest, told: [...told] }, notes }
}

export function countNow(now = Date.now()) {
  const more = { hits: live.hits, sent: live.sent }
  live.hits = live.sent = 0
  const { next, notes } = check(addUp(load(), more, network(), now), now, disk().share)
  save(next)
  live.rest = next.rest
  const days = IDS.filter((id) => next.rest[id]).map((id) => backOn(next, id, now)).sort()
  live.back = days.length ? nice(days.at(-1)!) : ''
  return notes
}

export function setGuard(on: boolean) { save({ ...load(), off: !on }); countNow() }

export function report(now = Date.now()) {
  const u = load(), d = disk()
  return { guard: !u.off, disk: { used: d.used, total: d.total, share: d.share }, meters: IDS.map((id) => ({ id, label: LIMITS[id].label, month: LIMITS[id].month, limit: LIMITS[id].limit, stop: LIMITS[id].stop, used: used(u, id, now) + (id === 'net' ? 0 : live[id]) })) }
}

export function startUsage(owner: () => string | undefined) {
  if (live.started) return
  live.started = true
  const before = new WeakMap<object, number>()
  subscribe('http.server.response.finish', (m) => {
    const { request, socket } = m as { request: { headers: { host?: string } }; socket: { bytesWritten: number } | null }
    if (!socket) return
    const size = socket.bytesWritten - (before.get(socket) || 0)
    before.set(socket, socket.bytesWritten)
    if (viaLink(request.headers.host)) { live.hits++; live.sent += size }
  })
  const tick = async () => {
    const notes = countNow(), id = owner()
    if (!notes.length || !id) return
    const { send } = await import('./alerts.ts')
    await asPerson(id, async () => { for (const n of notes) await send({ ...n, url: '/settings#limits', tag: 'limits' }) })
  }
  const run = () => void tick().catch((e) => console.error('usage', e))
  run()
  setInterval(run, 60_000).unref()
}
