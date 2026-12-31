import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-usage-'))
process.env.JOB_HUNT_DATA = dir
process.env.JOB_HUNT_HOST = 'server.example.net:8443'
const U = await import('../src/lib/usage.ts'), D = await import('../src/lib/db.ts'), A = await import('../src/lib/accounts.ts'), { mine } = await import('../src/lib/session.ts')
const { refresh } = await import('../src/lib/sources/index.ts')
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const at = (d: string) => Date.parse(`${d}T12:00:00Z`), TB = 1e12, LINK = 'server.example.net'
const use = (days: Record<string, Partial<import('../src/lib/usage.ts').Day>>, more = {}) => ({ days: Object.fromEntries(Object.entries(days).map(([d, v]) => [d, { net: 0, hits: 0, sent: 0, ...v }])), rest: {}, told: [], off: false, ...more })

test('Oracle counts from the 1st, Vercel the last 30 days', () => {
  const u = use({ '2026-11-20': { net: 5, hits: 5 }, '2026-12-05': { net: 7, hits: 7 }, '2026-12-31': { net: 1, hits: 1 } })
  assert.equal(U.used(u, 'net', at('2026-12-31')), 8)
  assert.equal(U.used(u, 'hits', at('2026-12-31')), 8)
  assert.equal(U.used(u, 'hits', at('2026-12-15')), 13)
  assert.equal(U.used(u, 'net', at('2027-01-01')), 0)
  assert.equal(U.used(u, 'hits', at('2027-01-01')), 8)
})

test('the server counter is added up, also after a restart', () => {
  const now = at('2026-12-10'), none = { hits: 0, sent: 0 }
  let u = U.addUp(use({}), none, { boot: 'a', sent: 900 }, now)
  assert.equal(U.used(u, 'net', now), 0, 'what came before the first look is not counted')
  u = U.addUp(u, { hits: 2, sent: 10 }, { boot: 'a', sent: 1000 }, now)
  assert.equal(U.used(u, 'net', now), 100)
  u = U.addUp(u, { hits: 1, sent: 5 }, { boot: 'b', sent: 30 }, now)
  assert.deepEqual(u.days['2026-12-10'], { net: 130, hits: 3, sent: 15 })
  assert.deepEqual(U.addUp(u, none, null, now).days, u.days)
})

test('it warns, stops at 90% and starts again on the 1st', () => {
  const day = '2026-12-20', now = at(day)
  const warn = U.check(use({ [day]: { net: 7.5 * TB } }), now)
  assert.deepEqual([warn.next.rest, warn.notes.length], [{}, 1])
  assert.match(warn.notes[0].title, /75%/)
  assert.equal(U.check(warn.next, now).notes.length, 0, 'told once')
  const stop = U.check(use({ [day]: { net: 9.1 * TB } }), now)
  assert.deepEqual(stop.next.rest, { net: true })
  assert.match(stop.notes[0].title, /stopped/); assert.match(stop.notes[0].body, /1 January|January 1/)
  assert.deepEqual(U.check(stop.next, at('2026-12-31')).next.rest, { net: true })
  const back = U.check(stop.next, at('2027-01-01'))
  assert.deepEqual(back.next.rest, {}); assert.match(back.notes[0].title, /started again/)
  assert.deepEqual(U.check({ ...stop.next, off: true }, now).next.rest, {}, 'the switch turns it off')
})

test('the link opens again when old days drop out', () => {
  const u = use({ '2026-12-01': { hits: 300_000 }, '2026-12-10': { hits: 510_000 } }), stop = U.check(u, at('2026-12-15'))
  assert.deepEqual(stop.next.rest, { hits: true })
  assert.equal(U.backOn(stop.next, 'hits', at('2026-12-15')), '2026-12-31')
  assert.deepEqual(U.check(stop.next, at('2026-12-30')).next.rest, { hits: true })
  assert.deepEqual(U.check(stop.next, at('2026-12-31')).next.rest, {})
})

const owner = A.addPerson('owner@example.com', '', { owner: true }), other = A.addPerson('other@example.com')
const token = async (id: string) => A.resetPassword(A.resetToken(id), 'a long password')
const ask = async (t: string, host: string) => (await mine(() => Response.json('ok'))(new Request('http://x/api', { headers: { cookie: `jh=${t}`, host } }))).status
const today = () => new Date().toISOString().slice(0, 10)
const set = (v: Partial<import('../src/lib/usage.ts').Day>) => { D.asNobody(() => D.writeKv('usage', use({ [today()]: v }))); U.countNow() }

test('visitors wait, the owner can still look, and it opens by itself', async () => {
  const me = await token(owner), them = await token(other), direct = 'server.example.net:8443'
  assert.equal(await ask(them, LINK), 200)
  set({ hits: 900_000 })
  assert.deepEqual([U.stopped(), U.linkRests()], [false, true])
  assert.deepEqual([await ask(them, LINK), await ask(them, direct), await ask(me, LINK)], [503, 200, 200])
  set({ net: 9.5 * TB })
  assert.deepEqual([await ask(them, LINK), await ask(them, direct), await ask(me, LINK)], [503, 503, 200])
  await refresh()
  assert.equal(D.get<{ n: number }>('select count(*) n from companies')!.n, 0, 'nothing is read while it rests')
  set({})
  assert.deepEqual([U.stopped(), U.linkRests(), await ask(them, LINK)], [false, false, 200])
})

test('only requests from the public link are counted', async () => {
  set({})
  U.startUsage(() => undefined)
  const server = http.createServer((_, res) => res.end('x'.repeat(5000))).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const { port } = server.address() as { port: number }, agent = new http.Agent({ keepAlive: true })
  const go = (host: string) => new Promise<void>((done) => http.get({ port, host: '127.0.0.1', agent, headers: { host } }, (r) => r.resume().on('end', () => setTimeout(done, 20))))
  await go('server.example.net:8443'); await go(LINK); await go(LINK)
  const { meters } = U.report(), of = (id: string) => meters.find((m) => m.id === id)!.used
  assert.equal(of('hits'), 2)
  assert.ok(of('sent') > 10_000 && of('sent') < 11_000, String(of('sent')))
  agent.destroy(); server.close()
})
