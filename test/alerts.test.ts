import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-alerts-'))
process.env.JOB_HUNT_DATA = dir
const { addPerson } = await import('../src/lib/accounts.ts'), D = await import('../src/lib/db.ts')
const { isPushService, keys, news, subscribe } = await import('../src/lib/alerts.ts'), { saveJobs } = await import('../src/lib/sources/index.ts')
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const MIN = 60_000, sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } })
const add = (n: number) => saveJobs([{ source: 'lever', sourceId: `acme/${n}`, title: `Software Engineer ${n}`, company: `Acme ${n}`, location: 'Remote', remote: true, url: `https://jobs.lever.co/acme/${n}`, ats: 'lever', postedAt: Date.now() }])

test('the server only sends to real push services', () => {
  for (const u of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-by3p.notify.windows.com/w/?token=x']) assert.ok(isPushService(u), u)
  for (const u of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'http://169.254.169.254/opc/v2', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com@evil.com/x', 'file:///etc/passwd', '']) assert.ok(!isPushService(u), u)
  D.asPerson(addPerson('x@example.com'), () => { assert.equal(subscribe(sub('https://127.0.0.1/x')), false); assert.equal(subscribe(null), false); assert.equal(D.all('select * from devices').length, 0) })
  assert.deepEqual(keys(), keys())
})

test('alerts are grouped and told once', () => {
  D.asPerson(addPerson('a@example.com'), () => {
    assert.ok(subscribe(sub('https://fcm.googleapis.com/fcm/send/a')))
    const now = Date.now()
    assert.deepEqual(news(now + MIN), [])
    add(1); add(2); add(3)
    assert.deepEqual(news(now + 5 * MIN), [], 'new jobs wait until 30 minutes have passed')
    const [jobs, ...rest] = news(now + 31 * MIN)
    assert.match(jobs.title, /^3 new jobs for you$/)
    assert.match(jobs.body, / and 1 more$/)
    assert.equal(rest.length, 0)
    assert.deepEqual(news(now + 62 * MIN), [], 'not told twice')
    const at = now + 63 * MIN, put = (id: number, status: string) => D.run('insert into applications (job_id, status, created_at, updated_at) values (?, ?, ?, ?)', id, status, at, at)
    put(1, 'applied'); put(2, 'needs_answers'); put(3, 'running')
    assert.deepEqual(news(at + 1), [], 'waits while more are being sent')
    D.run(`update applications set status = 'applied' where status = 'running'`)
    assert.deepEqual(news(at + 2).map((a) => a.title), ['2 applications sent', '1 job needs your answers'])
    assert.deepEqual(news(at + 3), [])
  })
})
