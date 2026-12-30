import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-accounts-'))
process.env.JOB_HUNT_DATA = dir
const A = await import('../src/lib/accounts.ts'), D = await import('../src/lib/db.ts')
const { enqueue } = await import('../src/lib/queue.ts'), { addDoc, docFile, listDocs } = await import('../src/lib/docs.ts')
const { saveJobs } = await import('../src/lib/sources/index.ts'), { findJobs } = await import('../src/lib/search.ts')
const { usedJobs, wanted } = await import('../src/lib/people.ts'), { mine } = await import('../src/lib/session.ts')
const { DEFAULT_SETTINGS } = await import('../src/lib/defaults.ts')
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const PASS = 'a long password', get = (token?: string) => new Request('http://localhost/x', token ? { headers: { cookie: `jh=${token}` } } : {})
const sara = await A.signUp('Sara@Example.com', PASS), omar = await A.signUp('omar@example.com', PASS)
const saraMe = A.whoIs(sara)!, omarMe = A.whoIs(omar)!

test('two people share the jobs and nothing else', () => {
  saveJobs([{ source: 'lever', sourceId: 'acme/1', title: 'Software Engineer', company: 'Acme', location: 'Remote', remote: true, url: 'https://jobs.lever.co/acme/1', applyUrl: 'https://jobs.lever.co/acme/1/apply', ats: 'lever', postedAt: Date.now() }])
  const job = D.get<{ id: number }>('select id from jobs')!.id, search = DEFAULT_SETTINGS.search
  let doc = 0
  D.asPerson(saraMe.id, () => {
    D.saveProfile({ ...D.getProfile(), firstName: 'Sara' })
    D.saveSettings({ dailyLimit: 7 })
    doc = addDoc({ kind: 'resume', filename: 'sara.pdf', bytes: new Uint8Array([1]) })
    assert.equal(enqueue([job]).added, 1)
    assert.equal(findJobs(search)[0].status, 'queued')
  })
  D.asPerson(omarMe.id, () => {
    assert.equal(D.getProfile().firstName, '')
    assert.equal(D.getSettings().dailyLimit, 25)
    assert.deepEqual([listDocs().length, docFile(doc), D.all('select * from applications').length], [0, null, 0])
    // the same job is still open for the second person
    assert.equal(findJobs(search)[0].status, null)
    assert.equal(enqueue([job]).added, 1)
  })
  assert.deepEqual([...usedJobs()], [job])
})

test('work on the shared job list cannot read anyone', () => {
  assert.throws(() => D.all('select * from applications'), /no such table/)
  assert.throws(() => D.filesDir(), /No person/)
  D.asPerson(saraMe.id, () => D.asNobody(() => assert.throws(() => D.all('select * from answers'), /no such table/)))
  assert.throws(() => D.asPerson('../../etc', () => D.getProfile()), /Bad person/)
})

test('requests at the same time stay with their own person', async () => {
  const name = mine(async () => { await new Promise((r) => setTimeout(r, Math.random() * 20)); return Response.json(D.getProfile().firstName) })
  D.asPerson(omarMe.id, () => D.saveProfile({ ...D.getProfile(), firstName: 'Omar' }))
  const names = await Promise.all(Array.from({ length: 40 }, (_, i) => name(get(i % 2 ? sara : omar)).then((r) => r.json())))
  assert.ok(names.every((n, i) => n === (i % 2 ? 'Sara' : 'Omar')))
})

test('every data route asks for a login', async () => {
  assert.equal((await mine(() => Response.json('secret'))(get())).status, 401)
  assert.equal((await mine(() => Response.json('secret'))(get('made-up'))).status, 401)
  const routes = fs.readdirSync('src/app/api', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('route.ts') && f !== path.join('account', 'route.ts'))
  assert.ok(routes.length >= 12)
  for (const f of routes) {
    const made = fs.readFileSync(path.join('src/app/api', f), 'utf8').match(/export .*\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b.*/g) || []
    assert.ok(made.length, f)
    for (const line of made) assert.match(line, /^export const [A-Z]+ = mine\(/, `${f}: ${line}`)
  }
})

test('passwords, sessions and reset links', async () => {
  await assert.rejects(A.signUp('sara@example.com', PASS), /already an account/)
  await assert.rejects(A.signUp('new@example.com', 'short'), /10 characters/)
  await assert.rejects(A.signUp('not an email', PASS), /Check the email/)
  await assert.rejects(A.logIn('sara@example.com', 'wrong password'), /Wrong email or password/)
  await assert.rejects(A.logIn('nobody@example.com', PASS), /Wrong email or password/)
  const second = await A.logIn('SARA@example.com', PASS)
  assert.equal(A.whoIs(second)!.id, saraMe.id)
  A.logOut(second)
  assert.equal(A.whoIs(second), null)
  const link = A.resetToken(saraMe.id), fresh = await A.resetPassword(link, 'another password')
  assert.equal(A.whoIs(sara), null, 'other devices are logged out')
  assert.equal(A.whoIs(fresh)!.id, saraMe.id)
  await assert.rejects(A.resetPassword(link, 'third password'), /already used/)
  await assert.rejects(A.logIn('sara@example.com', PASS), /Wrong/)
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith('accounts.db'))) assert.ok(!fs.readFileSync(path.join(dir, f)).includes(fresh), 'tokens are not saved as they are')
})

test('guessing a password is stopped', async () => {
  for (let i = 0; i < 10; i++) await assert.rejects(A.logIn('omar@example.com', `guess number ${i}`), /Wrong/)
  await assert.rejects(A.logIn('omar@example.com', PASS), /Too many tries/)
})

test('a deleted account leaves nothing behind', async () => {
  const token = await A.signUp('gone@example.com', PASS), me = A.whoIs(token)!, folder = path.join(dir, 'people', me.id)
  D.asPerson(me.id, () => addDoc({ kind: 'resume', filename: 'cv.pdf', bytes: new Uint8Array([1]) }))
  await assert.rejects(A.removePerson(me, 'wrong password'), /Wrong password/)
  assert.ok(fs.existsSync(folder))
  await A.removePerson(me, PASS)
  assert.ok(!fs.existsSync(folder))
  assert.equal(A.whoIs(token), null)
  assert.throws(() => D.asPerson(me.id, () => D.getProfile()), /gone/)
  assert.ok(!fs.existsSync(folder))
  assert.ok(wanted().search.roles.length)
})

test('the number of accounts and the size of files have a limit', async () => {
  process.env.JOB_HUNT_MAX_PEOPLE = String(A.allPeople().length)
  try { await assert.rejects(A.signUp('late@example.com', PASS), /full right now/) } finally { delete process.env.JOB_HUNT_MAX_PEOPLE }
  D.asPerson(omarMe.id, () => {
    const add = () => addDoc({ kind: 'certificate', filename: 'a.pdf', bytes: new Uint8Array(10 * 1024 * 1024) })
    for (let i = 0; i < 5; i++) add()
    assert.throws(add, /over 50 MB together/)
  })
})
