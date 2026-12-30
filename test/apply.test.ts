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
import type { Search } from '../src/lib/types.ts'

// must be set before the database is opened
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-hunt-test-'))
process.env.JOB_HUNT_DATA = dir
process.env.JOB_HUNT_HIDE_WINDOW = '1'
const { browserPath, closeHidden, hiddenBrowser, openWindow } = await import('../src/lib/apply/browser.ts')
const { fillForm, findForm, settle, submitForm } = await import('../src/lib/apply/form.ts')
const { applyOnce, assist, viaCompany } = await import('../src/lib/apply/worker.ts')
const { resolveBoardJobs, sameTitle } = await import('../src/lib/apply/find.ts')
const { READERS } = await import('../src/lib/sources/boards.ts')
const { HttpError } = await import('../src/lib/sources/http.ts')
const { all, get, run, saveProfile, stayAs } = await import('../src/lib/db.ts')
const { addPerson } = await import('../src/lib/accounts.ts')
const { enqueue, openQuestions, saveAnswers } = await import('../src/lib/queue.ts')
const { saveJobs, slugsFor } = await import('../src/lib/sources/index.ts')
const { baseTitle, findJobs } = await import('../src/lib/search.ts')
const { DEFAULT_SETTINGS } = await import('../src/lib/defaults.ts')
type Application = import('../src/lib/types.ts').Application
type Job = import('../src/lib/types.ts').Job

const got: Record<string, Record<string, string>> = {}
const me = addPerson('test@example.com')
stayAs(me)
const resume = path.join(dir, 'people', me, 'files', 'resume.pdf')
let browser: Browser, base = ''
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x')
  if (u.pathname === '/submit') {
    let body = ''
    req.on('data', (d) => { body += d }).on('end', () => { got[u.searchParams.get('form')!] = JSON.parse(body); res.end('ok') })
    return
  }
  if (u.pathname === '/slow') { setTimeout(() => res.end('ok'), 1500); return }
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
  await settle(page)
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
    t.test('a covered button is not reported as sent', async () => {
      const r = await go('covered')
      assert.equal(r.result, 'covered')
      assert.ok(!('covered' in got))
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
    t.test('a question that appears after a slow save also stops it', async () => {
      const r = await go('saving')
      assert.deepEqual(r.missing.map((m) => m.label), ['How many hours per week?'])
      assert.equal(got.saving, undefined)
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
  // the buttons are at the bottom of the box, under the job info
  await page.mouse.click(box.x + 50, box.y + box.height - 25)
  for (let i = 0; i < 60 && app().sent === '[]'; i++) await page.waitForTimeout(250)
  assert.equal(await page.inputValue('#first_name'), 'Test')
  assert.ok(!('greenhouse' in got), 'the person sends it, not the app')
  await page.getByRole('button', { name: 'Submit application' }).click()
  for (let i = 0; i < 40 && !('greenhouse' in got); i++) await page.waitForTimeout(250)
  assert.equal(got.greenhouse.question_3, 'Yes')
  // the app stops after filling, so the person marks it as submitted
  assert.equal(app().status, 'needs_you')
})

test('names a company page might have, and titles that are the same job', () => {
  assert.deepEqual(slugsFor('Software Mind'), ['softwaremind', 'software-mind'])
  assert.deepEqual(slugsFor('Acme Technologies Inc.', ['acme-tech']), ['acme-tech', 'acmetechnologiesinc', 'acme-technologies-inc', 'acme'])
  assert.deepEqual(slugsFor('X'), [])
  for (const [a, b, same] of [
    ['GRE | Senior Full Stack Engineer (.NET C#, Vue.js, AWS)', 'Senior Full Stack Engineer (.NET C#, Vue.js, AWS)', true],
    ['Full Stack Developer \u2013 Agentic AI & Automation', 'Full Stack Developer - Agentic AI & Automation', true],
    ['Backend Engineer', 'Senior Backend Engineer', false],
    ['Software Engineer', 'Software Engineer II', false],
    ['Frontend Developer', 'Backend Developer', false],
  ] as const) assert.equal(sameTitle(a, b), same, `${a} / ${b}`)
})

test('one role listed for many countries shows once, and the company limit is counted', () => {
  assert.equal(baseTitle('LLM Engineer (Remote - Turkey)'), 'LLM Engineer')
  assert.equal(baseTitle('Frontend Developer (React)'), 'Frontend Developer (React)')
  const post = (n: number, title: string) => ({ source: 'ashby', sourceId: `orbit/${n}`, title, company: 'Orbit Labs', location: 'Remote', remote: true, url: base + 'ashby', applyUrl: base + 'ashby', ats: 'ashby' as const, postedAt: Date.now() - n * 60_000 })
  saveJobs([post(1, 'Platform Engineer (Remote - Greece)'), post(2, 'Platform Engineer (Remote - Serbia)'), post(3, 'Data Engineer'), post(4, 'Web Engineer')])
  const s = { ...DEFAULT_SETTINGS.search, roles: [], keywords: ['Engineer'], levels: ['junior', 'mid', 'intern', 'senior'] as Search['levels'], within: 0 }
  const mine = findJobs(s).filter((j) => j.company === 'Orbit Labs')
  assert.deepEqual(mine.map((j) => [j.title, j.limited]), [['Platform Engineer (Remote - Greece)', false], ['Data Engineer', false], ['Web Engineer', true]])
})

test('a job board post is linked to the company page, and only that one is sent', async () => {
  const id = '0f3c1a2b-1111-4222-8333-444455556666', asked: string[] = [], saved = { ...READERS }
  for (const ats of Object.keys(READERS) as (keyof typeof READERS)[]) {
    READERS[ats] = async (slug: string) => {
      asked.push(`${ats}/${slug}`)
      if (ats !== 'lever' || slug !== 'nimbus-cloud') throw new HttpError(404, 'test')
      const post = (n: string, title: string) => ({ source: 'lever', sourceId: `nimbus-cloud/${n}`, title, company: 'Nimbus Cloud', location: 'Remote', remote: true, url: base + 'lever', applyUrl: base + 'lever', ats: 'lever' as const, postedAt: Date.now() })
      return { name: 'Nimbus Cloud', jobs: [post(id, 'Frontend Developer, React (Remote)'), post('1f3c1a2b-1111-4222-8333-444455556666', 'Backend Developer')] }
    }
  }
  try {
    const board = (n: string, title: string, company: string) => ({ source: 'himalayas', sourceId: n, title, company, location: 'Worldwide', remote: true, url: `https://himalayas.app/companies/${company.toLowerCase().replace(' ', '-')}/jobs/${n}`, postedAt: Date.now() })
    saveJobs([board('h1', 'Frontend Developer - React', 'Nimbus Cloud'), board('h2', 'Frontend Engineer', 'Quiet Co')])
    const job = (n: string) => get<Job>('select * from jobs where source_id = ?', n)!
    // the queue never takes a post it can't send
    assert.deepEqual(enqueue([job('h1').id, job('h2').id]), { added: 0, already: 0, companyLimit: 0, byHand: 2 })

    await resolveBoardJobs()
    const real = job(`nimbus-cloud/${id}`)
    assert.equal(job('h1').same_as, real.id)
    assert.equal(job('h2').same_as, null)
    assert.ok(job('h2').looked_at > 0)
    assert.ok(asked.includes('lever/nimbus-cloud') && asked.includes('lever/quietco'))

    assert.deepEqual(enqueue([real.id]), { added: 1, already: 0, companyLimit: 0, byHand: 0 })
    delete got.lever
    await applyOnce(get<Application>('select * from applications where job_id = ?', real.id)!, real)
    assert.equal(get<Application>('select * from applications where job_id = ?', real.id)!.status, 'applied')
    assert.equal(got.lever.name, 'Test Person')

    // tried again by hand and still not found: it says so plainly
    run(`insert into applications (job_id, status, created_at, updated_at) values (?, 'queued', 1, 1)`, job('h2').id)
    await viaCompany(get<Application>('select * from applications where job_id = ?', job('h2').id)!, job('h2'))
    const left = get<Application>('select * from applications where job_id = ?', job('h2').id)!
    assert.equal(left.status, 'needs_you')
    assert.match(left.reason, /^Not found on a company page the app can fill\. Apply on Himalayas yourself\.$/)
  } finally { Object.assign(READERS, saved) }
})

test('a site that checks for bots opens in the normal browser instead', async () => {
  FORMS.challenge = '<!doctype html><title>Just a moment...</title><h1>Performing security verification</h1>'
  saveJobs([{ source: 'wwr', sourceId: 'bot', title: 'Software Engineer', company: 'Gate', location: 'Remote', remote: true, url: base + 'challenge', postedAt: Date.now() }])
  const job = get<Job>(`select * from jobs where source_id = 'bot'`)!
  run(`insert into applications (job_id, status, created_at, updated_at) values (?, 'needs_you', 1, 1)`, job.id)
  await assist(get<Application>('select * from applications where job_id = ?', job.id)!, job)
  assert.match(get<Application>('select * from applications where job_id = ?', job.id)!.reason, /opened in your normal browser/)
  assert.ok(!(await openWindow(async () => {})).pages().some((p) => p.url().endsWith('/challenge')), 'the tab is closed')
})
