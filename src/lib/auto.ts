import { allPeople } from './accounts.ts'
import { resumeFile } from './apply/worker.ts'
import { wake } from './awake.ts'
import { asPerson, get, getProfile, getSettings, readKv, saveSettings, writeKv } from './db.ts'
import { enqueue } from './queue.ts'
import { findJobs } from './search.ts'
import { stopped } from './usage.ts'

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE

// done: jobs already handled, so one the person removed is not sent again
type Auto = { since: number; done: number[] }

// what is missing before the app can apply for someone
export function notReady() {
  const p = getProfile()
  if (!p.firstName || !p.lastName || !p.email) return 'Add your name and email to your profile first.'
  return resumeFile() ? '' : 'Add your resume to your profile first.'
}

export function turnAuto(on: boolean) {
  const problem = on ? notReady() : ''
  if (problem) return problem
  // only jobs found from now on
  if (on && !getSettings().autoApply) writeKv('auto', { since: Date.now(), done: [] })
  saveSettings({ autoApply: on })
  return ''
}

// puts new matches in the queue for this person
export function applyNew(now = Date.now()) {
  const s = getSettings()
  if (!s.autoApply || s.paused || stopped() || notReady()) return 0
  const { since = now, done = [] } = readKv<Auto>('auto'), old = new Set(done)
  // a day at most, so new filters or a long stop don't send a pile at once
  const from = Math.max(since, now - DAY)
  const fresh = findJobs({ ...s.search, within: 0 }).filter((j) => j.ats && j.first_seen_at >= from && j.posted_at > now - 7 * DAY && !old.has(j.id))
  // Greenhouse text comes a bit later, and it says how many years they want
  const read = (id: number) => !get(`select 1 from jobs where id = ? and source = 'greenhouse' and detailed = 0`, id)
  const go = fresh.filter((j) => !j.status && !j.limited && read(j.id)).map((j) => j.id)
  const handled = [...fresh.filter((j) => j.status).map((j) => j.id), ...go]
  if (!handled.length) return 0
  const added = go.length ? enqueue(go).added : 0
  writeKv('auto', { since, done: [...done, ...handled].slice(-3000) })
  return added
}

const store = globalThis as unknown as { jobHuntAuto?: boolean }
export function startAuto() {
  if (store.jobHuntAuto) return
  store.jobHuntAuto = true
  setInterval(() => {
    for (const id of allPeople()) {
      try { if (asPerson(id, () => applyNew())) wake(id) } catch (e) { console.error('auto apply', e) }
    }
  }, MINUTE)
}
