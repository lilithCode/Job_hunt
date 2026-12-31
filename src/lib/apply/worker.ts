import path from 'node:path'
import type { BrowserContext, Page } from 'playwright-core'
import { all, asPerson, filesDir, get, getProfile, getSettings, person, run, shotsDir } from '../db.ts'
import { allPeople, dailyMax } from '../accounts.ts'
import { awake, wake } from '../awake.ts'
import { stopped } from '../usage.ts'
import { countriesIn } from '../countries.ts'
import { isOffLimits } from '../ats.ts'
import { spawn } from 'node:child_process'
import { appliedToday, setApp, UNDO_MS } from '../queue.ts'
import { saveDetails } from '../sources/index.ts'
import { FEEDS } from '../sources/feeds.ts'
import { sourceLabel } from '../source-label.ts'
import { getGreenhouseJob } from '../sources/boards.ts'
import { HttpError } from '../sources/http.ts'
import type { Application, Field, Job } from '../types.ts'
import { cleanLabel, questionKey, resolve, type Ctx, type Saved } from './answers.ts'
import { closeHidden, closeWindow, hiddenBrowser, openWindow } from './browser.ts'
import { findCompanyPost } from './find.ts'
import { fillForm, findForm, highlight, isDone, settle, submitForm, type Files } from './form.ts'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function contextFor(job: Pick<Job, 'company' | 'title' | 'location'>): Ctx {
  const s = getSettings()
  return {
    profile: getProfile(), company: job.company, role: job.title, jobCountries: countriesIn(job.location),
    saved: all<Omit<Saved, 'options'> & { options: string }>('select key, label, options, answer from answers').map((a) => ({ ...a, options: JSON.parse(a.options) })),
    acceptTerms: s.acceptTerms, sendCoverLetter: s.sendCoverLetter,
  }
}

export function resumeFile(): string | null {
  const d = get<{ stored: string; filename: string }>(`select stored, filename from documents where kind = 'resume' order by is_default desc, created_at desc limit 1`)
  return d ? path.join(filesDir(), d.stored) : null
}

// Greenhouse tells us its questions up front, so jobs that need answers never open a browser
async function precheck(job: Job, ctx: Ctx) {
  const r = await getGreenhouseJob(job.source_id)
  if (r.content) saveDetails(job.id, r.content)
  const types: Record<string, Field['type']> = { input_text: 'text', textarea: 'textarea', input_file: 'file', multi_value_single_select: 'select', multi_value_multi_select: 'checks' }
  return r.questions.flatMap((q): Field[] => {
    const f = q.fields[0]
    return f && types[f.type] ? [{ id: f.name, name: f.name, label: q.label, hint: '', type: types[f.type], options: f.values.map((v) => v.label), required: q.required }] : []
  }).filter((f) => resolve(f, ctx).kind === 'ask')
    .map((f) => ({ key: questionKey(f, ctx.company), label: cleanLabel(f.label, ctx.company), hint: f.hint, type: f.type, options: f.options }))
}

async function shoot(page: Page, id: number) {
  const name = `${id}.jpg`
  await page.screenshot({ path: path.join(shotsDir(), name), type: 'jpeg', quality: 60, fullPage: true, timeout: 10_000 }).catch(() => {})
  return name
}

const REASONS = {
  puzzle: 'The site showed a captcha. Open the form and finish it yourself.',
  code: 'The site emailed you a code to prove it is you. Open the form and enter it.',
  no_button: 'The form is filled but has no submit button we recognise.',
  covered: 'The Submit button could not be clicked, so nothing was sent. Open the form and finish it yourself.',
  unconfirmed: 'The form was sent but the site showed no confirmation. Check your email before sending it again.',
}

export async function applyOnce(app: Application, job: Job) {
  const ctx = contextFor(job), files: Files = { resume: resumeFile() }
  if (!files.resume) return setApp(app.id, { status: 'failed', reason: 'There is no resume on your profile yet.' })
  let ctxBrowser: BrowserContext | undefined
  try {
    if (job.ats === 'greenhouse') {
      try {
        const missing = await precheck(job, ctx)
        if (missing.length) return setApp(app.id, { status: 'needs_answers', reason: '', missing: JSON.stringify(missing) })
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) return closeJob(app, job)
      }
    }
    ctxBrowser = await (await hiddenBrowser()).newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })
    const page = await ctxBrowser.newPage()
    await page.goto(job.apply_url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    const frame = await findForm(page)
    if (frame === 'closed') return closeJob(app, job)
    if (!frame) return setApp(app.id, { status: 'needs_you', reason: 'No application form was found on the page.', shot: await shoot(page, app.id) })
    await settle(page)
    const { missing, sent } = await fillForm(frame, ctx, files)
    if (missing.length) return setApp(app.id, { status: 'needs_answers', reason: '', missing: JSON.stringify(missing) })
    // from here on a crash must not cause a second application
    setApp(app.id, { step: 'sending', sent: JSON.stringify(sent) })
    const result = await submitForm(page, frame)
    const shot = await shoot(page, app.id)
    if (result === 'applied') return setApp(app.id, { status: 'applied', reason: '', step: '', shot, applied_at: Date.now(), confirmed: 1 })
    const reason = typeof result === 'string' ? REASONS[result] : `The form was not accepted: ${result.errors.join('. ')}`
    setApp(app.id, { status: 'needs_you', step: result === 'unconfirmed' ? 'unconfirmed' : '', reason, shot })
  } catch (e) {
    const sending = get<Application>('select * from applications where id = ?', app.id)?.step === 'sending'
    if (sending) return setApp(app.id, { status: 'needs_you', step: 'unconfirmed', reason: REASONS.unconfirmed })
    const why = (e instanceof Error ? e.message : String(e)).split('\n')[0]
    const again = app.attempts < 1
    setApp(app.id, { status: again ? 'queued' : 'failed', attempts: app.attempts + 1, reason: again ? '' : /timeout/i.test(why) ? 'The page took too long to load.' : why })
  } finally {
    await ctxBrowser?.close().catch(() => {})
  }
}

export const siteName = (job: Pick<Job, 'publisher' | 'source'>) => job.publisher || FEEDS.find((f) => f.id === job.source)?.label || 'This job site'

// a job board post is sent through the company's own hiring page when the same job is found there
export async function viaCompany(app: Application, job: Job) {
  const real = await findCompanyPost(job).catch(() => null)
  if (!real) return setApp(app.id, { status: 'needs_you', step: '', reason: `Not found on a company page the app can fill. Apply on ${siteName(job)} yourself.` })
  if (get('select 1 from applications where job_id = ?', real.id)) return run('delete from applications where id = ?', app.id)
  run('update applications set job_id = ? where id = ?', real.id, app.id)
  setApp(app.id, { status: 'queued', step: '' })
}

function closeJob(app: Application, job: Job) {
  run('update jobs set closed = 1, closed_at = case when closed_at = 0 then ? else closed_at end where id = ?', Date.now(), job.id)
  setApp(app.id, { status: 'skipped', reason: 'This job is closed.' })
}

// the hiring sites see one server, so these are shared by everyone
const LANES = Number(process.env.JOB_HUNT_LANES) || 3, GAP = (Number(process.env.JOB_HUNT_GAP) || 8) * 1000
const lastStart = new Map<string, number>()

// newest job first, with a pause between applications to the same hiring system. 'later' means something is still waiting
function takeNext(): { app: Application; job: Job } | 'later' | null {
  const s = getSettings()
  if (s.paused || stopped() || appliedToday() >= Math.min(s.dailyLimit, dailyMax(person()))) return null
  const busy = new Set(all<{ company: string }>(`select j.company from applications a join jobs j on j.id = a.job_id where a.status = 'running'`).map((r) => r.company))
  const rows = all<{ id: number; job_id: number; ats: string; company: string; created_at: number }>(
    `select a.id, a.job_id, j.ats, j.company, a.created_at from applications a join jobs j on j.id = a.job_id where a.status = 'queued' and a.assist = 0 order by j.posted_at desc limit 200`)
  if (!rows.length) return null
  const now = Date.now()
  // a job board post only looks the company up, so it doesn't wait for a hiring system
  const next = rows.find((r) => r.created_at <= now - UNDO_MS && !busy.has(r.company) && (!r.ats || now - (lastStart.get(r.ats) || 0) >= GAP))
  if (!next) return 'later'
  if (next.ats) lastStart.set(next.ats, now)
  setApp(next.id, { status: 'running', step: 'filling' })
  return { app: get<Application>('select * from applications where id = ?', next.id)!, job: get<Job>('select * from jobs where id = ?', next.job_id)! }
}

// The window where the person finishes a job. Every page gets a small "Fill my details" button
const pageApp = new WeakMap<Page, number>()
const pageWatch = new WeakMap<Page, ReturnType<typeof setInterval>>()

async function stopPageAutomation(page: Page) {
  const watch = pageWatch.get(page)
  if (watch) clearInterval(watch)
  pageWatch.delete(page)
  pageApp.delete(page)
  await Promise.all(page.frames().map((frame) => frame.evaluate(() => {
    delete (window as Window & { __jobHunt?: unknown }).__jobHunt
    if (window.top === window) document.querySelector('job-hunt-helper')?.remove()
  }).catch(() => {})))
}

const HUMAN_CHECK = 'The site asked for human verification. Job Hunt stopped interacting with this form. Complete the check and submit it yourself, then mark it as submitted in Applications.'

const HELPER = (name: string) => `(() => {
  const call = window['${name}']; delete window['${name}']
  if (!call || window.top !== window || !/^https?:/.test(location.protocol)) return
  const add = () => {
    if (document.querySelector('job-hunt-helper')) return
    const host = document.createElement('job-hunt-helper'), root = host.attachShadow({ mode: 'closed' })
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647'
    root.innerHTML = '<style>.box{display:grid;gap:7px;max-width:min(460px,calc(100vw - 40px));padding:10px;border-radius:14px;background:#5d0703;color:#f6e8d8;font:500 13px/1.4 system-ui;box-shadow:0 6px 24px #2f0a0c55}.info{overflow-wrap:anywhere;color:#eedcc8}.actions{display:flex;flex-wrap:wrap;gap:8px}button{border:0;border-radius:20px;padding:9px 15px;font:600 13px system-ui;cursor:pointer;color:#5d0703;background:#eedcc8}button:hover{background:#fff6ea}button+button{color:#f6e8d8;background:#eedcc824}button+button:hover{background:#eedcc83d}</style><div class="box"><p class="info"></p><div class="actions"><button>Fill my details</button><button>Mark as applied</button></div></div>'
    const info = root.querySelector('.info')
    const [fill, done] = root.querySelectorAll('button')
    void call('info').then((job) => { if (job) info.textContent = job.title + ' · ' + job.company + ' · Posted ' + new Date(job.postedAt).toLocaleString() + ' · Source: ' + job.source })
    // clicks go through the box while it fills, or it can cover an answer list
    fill.onclick = async (e) => { if (!e.isTrusted) return; host.style.pointerEvents = 'none'; fill.textContent = 'Filling...'; fill.textContent = await call('fill'); host.style.pointerEvents = '' }
    done.onclick = async (e) => { if (!e.isTrusted) return; done.textContent = await call('done') }
    document.documentElement.append(host)
  }
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add()
})()`

async function fillPage(page: Page, id: number) {
  if (await botCheck(page)) {
    await stopPageAutomation(page)
    setApp(id, { status: 'needs_you', reason: HUMAN_CHECK, step: '' })
    return 'Human check detected. Job Hunt stopped. Finish it and submit the form yourself.'
  }
  const app = get<Application>('select * from applications where id = ?', id)!, job = get<Job>('select * from jobs where id = ?', app.job_id)!
  const frame = await findForm(page, 3000)
  if (!frame || frame === 'closed') return 'No form on this page'
  await settle(page)
  const { missing, sent } = await fillForm(frame, contextFor(job), { resume: resumeFile() }, true)
  if (await botCheck(page)) {
    await stopPageAutomation(page)
    setApp(id, { status: 'needs_you', reason: HUMAN_CHECK, sent: JSON.stringify(sent), missing: '[]', step: '' })
    return 'Filled what I could, then stopped. Finish the human check and submit the form yourself.'
  }
  await highlight(frame, missing, job.company)
  if (missing.length) {
    await stopPageAutomation(page)
    setApp(id, { status: 'needs_answers', reason: '', missing: JSON.stringify(missing), sent: JSON.stringify(sent), step: '' })
    return `${missing.length} question${missing.length === 1 ? '' : 's'} saved. Job Hunt stopped interacting. Answer on the Questions page, then reopen the form.`
  }
  await stopPageAutomation(page)
  setApp(id, { status: 'needs_you', reason: 'Filled once. Job Hunt stopped interacting with this form. Review the fields, complete any human check, submit it yourself, then mark it as submitted in Applications.', sent: JSON.stringify(sent), missing: '[]', step: '' })
  return 'Filled once. Job Hunt stopped interacting. Review, complete any human check, and submit it yourself.'
}

// Cloudflare's "Just a moment" page, which a browser run by an app can't get past
async function botCheck(page: Page) {
  const title = await page.title().catch(() => '')
  const text = await page.locator('body').innerText({ timeout: 3000 }).catch(() => '')
  const frames = await Promise.all(page.frames().filter((frame) => /hcaptcha|recaptcha|turnstile|challenges\.cloudflare/i.test(frame.url())).map(async (frame) => {
    const element = await frame.frameElement().catch(() => null)
    const box = await element?.boundingBox().catch(() => null)
    return !!box && box.width > 200 && box.height > 200 && box.y < 900 && box.y + box.height > 0
  }))
  const challenge = await page.locator('iframe[src*="challenges.cloudflare.com"],iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"]').evaluateAll((els) => els.some((el) => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 200 && r.height > 200 && r.top < innerHeight && r.bottom > 0
  })).catch(() => false)
  return frames.some(Boolean) || challenge || /^(just a moment|attention required)/i.test(title) || /performing security verification|checking if the site connection is secure|checking your browser|verify (?:that )?you are human|human verification|complete the security check|select (?:all|every) .{0,80}(?:image|picture|tile)/i.test(text.slice(0, 3000))
}

// the person's everyday browser, where these checks pass as normal
export function openInBrowser(url: string) {
  // tests run without any windows
  if (!/^https?:\/\//i.test(url) || process.env.JOB_HUNT_HIDE_WINDOW) return
  const [cmd, ...args] = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url]
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}

const finish = (id: number, confirmed = false) => setApp(id, {
  status: 'applied', reason: confirmed ? '' : 'Marked submitted by you; the hiring site confirmation was not verified.',
  step: '', missing: '[]', applied_at: Date.now(), confirmed: confirmed ? 1 : 0,
})

export async function assist(app: Application, job: Job) {
  const name = `jh${crypto.randomUUID().replaceAll('-', '')}`
  const me = person()
  const c = await openWindow(async (w) => {
    await w.exposeBinding(name, ({ page }, what: string) => asPerson(me, async () => {
      const id = pageApp.get(page)
      if (!id || isOffLimits(page.url())) return 'Not available here'
      if (what === 'info') {
        const job = get<Job>('select j.* from applications a join jobs j on j.id = a.job_id where a.id = ?', id)
        return job ? { title: job.title, company: job.company, postedAt: job.posted_at, source: sourceLabel(job.source, job.publisher) } : null
      }
      if (what === 'done') { finish(id); return 'Marked as submitted' }
      return fillPage(page, id).catch(() => 'Could not fill this page')
    }))
    await w.addInitScript(HELPER(name))
    // links that open in a new tab still belong to the same job
    w.on('page', async (p) => { const from = await p.opener(); const id = from && pageApp.get(from); if (id) pageApp.set(p, id) })
  })
  const page = await c.newPage()
  pageApp.set(page, app.id)
  const link = job.apply_url || job.url
  await page.goto(link, { waitUntil: 'domcontentloaded', timeout: 45_000 })
  if (await botCheck(page)) {
    await closeWindow()
    openInBrowser(link)
    return setApp(app.id, { reason: 'The site asked for human verification, so it opened in your normal browser. Finish it there, then mark the application as submitted here.' })
  }
  await page.bringToFront()
  // The person presses the helper once; filling here as well caused some controlled fields to duplicate values.
  let checking = false
  const watch = setInterval(async () => {
    if (page.isClosed()) return clearInterval(watch)
    if (checking) return
    checking = true
    try {
      if (await botCheck(page)) {
        clearInterval(watch)
        pageWatch.delete(page)
        await closeWindow()
        openInBrowser(link)
        setApp(app.id, { reason: 'The site asked for human verification, so it opened in your normal browser. Finish it there, then mark the application as submitted here.' })
      } else if (await isDone(page).catch(() => false)) {
        clearInterval(watch)
        pageWatch.delete(page)
        finish(app.id, true)
      }
    } finally { checking = false }
  }, 1500)
  pageWatch.set(page, watch)
}

const store = globalThis as unknown as { jobHuntWorker?: boolean }

export function startWorker() {
  if (store.jobHuntWorker) return
  store.jobHuntWorker = true
  // left over from the last time the app was closed
  for (const id of allPeople()) asPerson(id, () => {
    run(`update applications set status = 'needs_you', step = 'unconfirmed', reason = ? where status = 'running' and step = 'sending'`, REASONS.unconfirmed)
    run(`update applications set status = 'queued', step = '' where status = 'running'`)
  })

  let active = 0, idleSince = 0, scanned = 0
  const start = (me: string, app: Application, job: Job) => {
    active++
    void (job.ats ? applyOnce : viaCompany)(app, job).catch((e) => setApp(app.id, { status: 'failed', reason: String(e) }))
      // the account may have been deleted meanwhile
      .catch(() => {}).finally(() => { active--; wake(me) })
  }
  // one application for one person. True when something was started
  const turn = (me: string) => {
    for (const app of all<Application>('select * from applications where assist = 1')) {
      setApp(app.id, { assist: 0 })
      const job = get<Job>('select * from jobs where id = ?', app.job_id)!
      assist(app, job).catch((e) => setApp(app.id, { reason: `The window could not be opened. ${String(e.message).split('\n')[0]}` }))
    }
    const next = takeNext()
    awake.delete(me)
    // to the back of the line, so one long queue can't hold up everyone else
    if (next) awake.add(me)
    if (!next || next === 'later') return false
    start(me, next.app, next.job)
    return true
  }
  const tick = async () => {
    // a new day or a missed change
    if (Date.now() - scanned > 300_000) { scanned = Date.now(); allPeople().forEach(wake) }
    for (let more = true; more && active < LANES;) {
      more = false
      for (const me of [...awake]) {
        if (active >= LANES) break
        try { more = asPerson(me, () => turn(me)) || more } catch (e) { awake.delete(me); console.error('queue', e) }
      }
    }
    if (active) idleSince = 0
    else if (!idleSince) idleSince = Date.now()
    else if (Date.now() - idleSince > 60_000) { idleSince = Infinity; await closeHidden() }
  }
  void (async () => { for (;;) { await tick().catch((e) => console.error('queue', e)); await sleep(1000) } })()
}
