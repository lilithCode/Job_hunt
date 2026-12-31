import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-auto-'))
process.env.JOB_HUNT_DATA = dir
const { addPerson } = await import('../src/lib/accounts.ts'), D = await import('../src/lib/db.ts')
const { applyNew, turnAuto } = await import('../src/lib/auto.ts'), { saveJobs } = await import('../src/lib/sources/index.ts')
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const HOUR = 3_600_000, DAY = 24 * HOUR
let n = 0
// a new job, found at the given time
const add = (more: { title?: string; company?: string; source?: string; posted?: number; found?: number; ats?: string } = {}) => {
  const id = `made/${++n}`, source = more.source || 'lever'
  saveJobs([{ source, sourceId: id, title: more.title || `Software Engineer ${n}`, company: more.company || `Made Up ${n}`, location: 'Remote', remote: true, url: `https://example.com/${n}`, ats: (more.ats ?? source) as 'lever', postedAt: more.posted || Date.now() }])
  const row = D.get<{ id: number }>('select id from jobs where source_id = ?', id)!.id
  D.run('update jobs set first_seen_at = ? where id = ?', more.found || Date.now() + 1000, row)
  return row
}
const ready = () => {
  D.saveProfile({ ...D.getProfile(), firstName: 'Test', lastName: 'Person', email: 'test@example.com' })
  D.run(`insert into documents (kind, title, filename, stored, created_at) values ('resume', 'Resume', 'a.pdf', 'a.pdf', 1)`)
}
const queued = () => D.all<{ job_id: number }>('select job_id from applications order by job_id').map((r) => r.job_id)
const soon = () => Date.now() + 2000
// jobs are shared by everyone, so each test starts with the earlier ones closed
const as = (name: string, fn: () => void) => D.asPerson(addPerson(`${name}@example.com`), () => { D.run('update jobs set closed = 1'); fn() })

test('it is off until someone turns it on, and needs a profile and a resume', () => as('off', () => {
  add()
  assert.equal(applyNew(soon()), 0)
  assert.match(turnAuto(true), /name and email/)
  D.saveProfile({ ...D.getProfile(), firstName: 'Test', lastName: 'Person', email: 'test@example.com' })
  assert.match(turnAuto(true), /resume/)
  assert.equal(D.getSettings().autoApply, false)
  ready()
  assert.equal(turnAuto(true), '')
  assert.equal(D.getSettings().autoApply, true)
}))

test('only new matches are sent, each one once', () => as('new', () => {
  ready()
  add({ found: Date.now() - HOUR })
  turnAuto(true)
  const good = add()
  add({ title: 'Senior Software Engineer' }); add({ title: 'Head Chef' }); add({ posted: Date.now() - 20 * DAY }); add({ source: 'remotive', ats: '' })
  assert.equal(applyNew(soon()), 1)
  assert.deepEqual(queued(), [good])
  assert.equal(applyNew(soon()), 0)
  D.run('delete from applications')
  assert.equal(applyNew(soon()), 0, 'a removed job is not sent again')
  turnAuto(false); add()
  assert.equal(applyNew(soon()), 0, 'nothing after turning it off')
}))

test('it waits for the job text, and leaves out jobs that ask for too many years', () => as('text', () => {
  ready(); turnAuto(true)
  const ok = add({ source: 'greenhouse' }), much = add({ source: 'greenhouse' })
  assert.equal(applyNew(soon()), 0)
  D.run('update jobs set detailed = 1 where id = ?', ok); D.run('update jobs set detailed = 1, min_years = 6 where id = ?', much)
  assert.equal(applyNew(soon()), 1)
  assert.deepEqual(queued(), [ok])
}))

test('limits and pause are followed', () => as('limits', () => {
  ready(); turnAuto(true); D.saveSettings({ perCompany: 2, paused: true })
  for (const t of ['Frontend Developer', 'Software Engineer', 'Full Stack Developer', 'Web Developer']) add({ title: t, company: 'Same Company' })
  assert.equal(applyNew(soon()), 0)
  D.saveSettings({ paused: false })
  assert.equal(applyNew(soon()), 2)
  assert.equal(applyNew(soon()), 0)
}))

test('new filters or a long stop never send an old pile', () => as('pile', () => {
  ready(); turnAuto(true); D.writeKv('auto', { since: Date.now() - 30 * DAY, done: [] })
  add({ found: Date.now() - 3 * DAY, posted: Date.now() - 3 * DAY })
  assert.equal(applyNew(soon()), 0)
  add({ found: Date.now() - 3 * HOUR })
  assert.equal(applyNew(soon()), 1)
}))

test('one person turning it on does nothing for others', () => {
  let other = ''
  as('one', () => { ready(); turnAuto(true) })
  as('two', () => { ready(); other = D.person(); add(); assert.equal(applyNew(soon()), 0) })
  D.asPerson(other, () => assert.deepEqual(queued(), []))
})
