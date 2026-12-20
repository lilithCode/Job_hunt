import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { chromium, type Browser } from 'playwright-core'
import { FORMS } from './fixtures/forms.ts'
import { ctx, profile } from './profile.ts'

// must be set before the database is opened
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-test-'))
process.env.JOB_HUNT_DATA = dir
process.env.JOB_HUNT_HIDE_WINDOW = '1'
const { browserPath, closeHidden, hiddenBrowser, openWindow } = await import('../src/lib/apply/browser.ts')
const { fillForm, findForm, submitForm } = await import('../src/lib/apply/form.ts')
const { applyOnce, assist } = await import('../src/lib/apply/worker.ts')
const { all, get, run, saveProfile } = await import('../src/lib/db.ts')
const { enqueue, openQuestions, saveAnswers } = await import('../src/lib/queue.ts')
const { saveJobs } = await import('../src/lib/sources/index.ts')
type Application = import('../src/lib/types.ts').Application
type Job = import('../src/lib/types.ts').Job

const got: Record<string, Record<string, string>> = {}
const resume = path.join(dir, 'files', 'resume.pdf')
let browser: Browser, base = ''
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x')
  if (u.pathname === '/submit') {
    let body = ''
    req.on('data', (d) => { body += d }).on('end', () => { got[u.searchParams.get('form')!] = JSON.parse(body); res.end('ok') })
    return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(FORMS[u.pathname.slice(1)] || '<p>captcha</p>')
})

before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  saveProfile(profile)
  fs.writeFileSync(resume, '%PDF-1.4 test')
  run(`insert into documents (kind, title, filename, stored, is_default, created_at) values ('resume', 'Resume', 'resume.pdf', 'resume.pdf', 1, 1)`)
  browser = await chromium.launch({ executablePath: browserPath(), headless: true })
})
after(async () => {
  await Promise.all([browser.close(), closeHidden(), openWindow(async () => {}).then((w) => w.close())])
  server.closeAllConnections()
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function go(form: string, wait?: number) {
  const page = await browser.newPage()
  await page.goto(base + form)
  const frame = await findForm(page, 3000)
  assert.ok(frame && frame !== 'closed', 'form found')
  const { missing, sent } = await fillForm(frame, ctx(), { resume })
  const result = missing.length ? null : await submitForm(page, frame, wait)
  await page.close()
  return { missing, sent, result }
}

test('every form is filled and sent', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('greenhouse', async () => {
      const r = await go('greenhouse')
      assert.deepEqual(r.missing, [])
      assert.equal(r.result, 'applied')
      const g = got.greenhouse
      assert.equal(g.country, 'Pakistan +92')
      assert.equal(g['candidate-location'], 'Lahore, Punjab, Pakistan')
      assert.equal(g.resume, 'resume.pdf')
      assert.deepEqual([g.question_2, g.question_3, g.question_4], ['No', 'Yes', 'No'])
      assert.equal(g.gender, '')
    }),
    t.test('lever', async () => {
      const r = await go('lever')
      assert.deepEqual(r.missing, [])
      assert.equal(r.result, 'applied')
      assert.equal(got.lever.name, 'Test Person')
      assert.equal(got.lever.langs, 'English (ENG); Urdu (URD)')
      assert.equal(got.lever.based, 'No')
      assert.equal(got.lever.source, 'b')
      assert.equal(got.lever['urls[GitHub]'], profile.github)
    }),
    t.test('ashby', async () => {
      const r = await go('ashby')
      assert.deepEqual(r.missing, [])
      assert.equal(r.result, 'applied')
      assert.equal(got.ashby.loc, 'Pakistan')
      assert.equal(got.ashby.hear, 'Job board')
      assert.equal(got.ashby.auth, 'Yes')
    }),
    t.test('workable', async () => {
      const r = await go('workable')
      assert.deepEqual(r.missing, [])
      assert.equal(r.result, 'applied')
      assert.equal(got.workable.CA_1, 'NO')
      assert.equal(got.workable.privacy, 'on')
    }),
    t.test('an unknown question stops before anything is sent', async () => {
      const r = await go('unknown')
      assert.deepEqual(r.missing.map((m) => m.label), ['What is your favourite sorting algorithm and why?'])
      assert.deepEqual(r.sent, [])
      assert.equal(got.unknown, undefined)
    }),
    t.test('a question that appears later also stops it', async () => {
      const r = await go('followup')
      assert.deepEqual(r.missing.map((m) => m.label), ['Which team would you join?'])
      assert.equal(got.followup, undefined)
    }),
    t.test('a captcha is left to the person', async () => assert.equal((await go('captcha')).result, 'puzzle')),
    t.test('no confirmation is not counted as applied', async () => assert.equal((await go('silent', 2500)).result, 'unconfirmed')),
  ])
})

test('jobs that start together share one browser', async () => {
  const all = await Promise.all([hiddenBrowser(), hiddenBrowser(), hiddenBrowser()])
  assert.equal(new Set(all).size, 1)
})

test('the queue from start to finish', async () => {
  const job = (n: number, form: string, company: string) => ({
    source: 'ashby', sourceId: `${company}/${n}`, title: `Software Engineer ${n}`, company, location: 'Remote', remote: true,
    url: base + form, applyUrl: base + form, ats: 'ashby' as const, postedAt: Date.now() - n * 60_000,
  })
  saveJobs([job(1, 'ashby', 'One'), job(2, 'ashby', 'One'), job(3, 'ashby', 'One'), job(4, 'unknown', 'Acme'), job(5, 'closed', 'Three')])
  const ids = all<{ id: number }>('select id from jobs').map((j) => j.id)
  assert.deepEqual(enqueue(ids), { added: 4, already: 0, companyLimit: 1, byHand: 0 })
  assert.deepEqual(enqueue(ids), { added: 0, already: 4, companyLimit: 1, byHand: 0 })

  const work = () => Promise.all(all<Application>(`select * from applications where status = 'queued'`).map((a) => applyOnce(a, get<Job>('select * from jobs where id = ?', a.job_id)!)))
  const states = () => all<{ company: string; status: string }>('select j.company, a.status from applications a join jobs j on j.id = a.job_id order by j.id').map((r) => `${r.company} ${r.status}`)
  await work()
  assert.deepEqual(states(), ['One applied', 'One applied', 'Acme needs_answers', 'Three skipped'])

  // the job names no country, so the visa question is asked too
  const open = openQuestions()
  assert.deepEqual(open.map((q) => q.label).sort(), ['What is your favourite sorting algorithm and why?', 'Will you now or in the future require visa sponsorship?'])
  const [algorithm, visa] = open.sort((a, b) => a.label.localeCompare(b.label))
  assert.equal(saveAnswers([{ ...algorithm, answer: 'Merge sort, it is stable.' }]), 0)
  assert.equal(saveAnswers([{ ...visa, answer: 'Yes' }]), 1)
  await work()
  assert.equal(states()[2], 'Acme applied')
  assert.equal(got.unknown.question_9, 'Merge sort, it is stable.')
})

test('the window where the person finishes a job', async () => {
  saveJobs([{ source: 'wwr', sourceId: 'hand', title: 'Software Engineer', company: 'Acme', location: 'Germany', remote: true, url: base + 'greenhouse', postedAt: Date.now() }])
  const job = get<Job>(`select * from jobs where source_id = 'hand'`)!
  run(`insert into applications (job_id, status, created_at, updated_at) values (?, 'needs_you', 1, 1)`, job.id)
  const app = () => get<Application>('select * from applications where job_id = ?', job.id)!
  delete got.greenhouse
  await assist(app(), job)
  const page = (await openWindow(async () => {})).pages().find((p) => p.url().endsWith('/greenhouse'))!
  // nothing is typed until the button is pressed, and the page can't reach the button's function
  assert.equal(await page.inputValue('#first_name'), '')
  assert.deepEqual(await page.evaluate(() => Object.keys(window).filter((k) => /^jh[0-9a-f]{32}$/.test(k))), [])
  const box = (await page.locator('job-hunt-helper').boundingBox())!
  await page.mouse.click(box.x + 50, box.y + box.height / 2)
  for (let i = 0; i < 60 && app().sent === '[]'; i++) await page.waitForTimeout(250)
  assert.equal(await page.inputValue('#first_name'), 'Test')
  assert.ok(!('greenhouse' in got), 'the person sends it, not the app')
  await page.getByRole('button', { name: 'Submit application' }).click()
  for (let i = 0; i < 40 && app().status !== 'applied'; i++) await page.waitForTimeout(250)
  assert.equal(app().status, 'applied')
  assert.equal(got.greenhouse.question_3, 'Yes')
})
