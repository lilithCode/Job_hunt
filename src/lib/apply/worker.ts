import path from 'node:path'
import type { BrowserContext, Page } from 'playwright-core'
import { all, FILES_DIR, get, getProfile, getSettings, run, SHOTS_DIR } from '../db.ts'
import { countriesIn } from '../countries.ts'
import { isOffLimits } from '../ats.ts'
import { appliedToday, setApp, UNDO_MS } from '../queue.ts'
import { saveDetails } from '../sources/index.ts'
import { getGreenhouseJob } from '../sources/boards.ts'
import { HttpError } from '../sources/http.ts'
import type { Application, Field, Job } from '../types.ts'
import { cleanLabel, questionKey, resolve, type Ctx, type Saved } from './answers.ts'
import { closeHidden, hiddenBrowser, openWindow } from './browser.ts'
import { fillForm, findForm, highlight, isDone, submitForm, type Files } from './form.ts'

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
  return d ? path.join(FILES_DIR, d.stored) : null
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
  await page.screenshot({ path: path.join(SHOTS_DIR, name), type: 'jpeg', quality: 60, fullPage: true, timeout: 10_000 }).catch(() => {})
  return name
}

const REASONS = {
  puzzle: 'The site showed a captcha. Open the form and finish it yourself.',
  code: 'The site emailed you a code to prove it is you. Open the form and enter it.',
  no_button: 'The form is filled but has no submit button we recognise.',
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
    const { missing, sent } = await fillForm(frame, ctx, files)
    if (missing.length) return setApp(app.id, { status: 'needs_answers', reason: '', missing: JSON.stringify(missing) })
    // from here on a crash must not cause a second application
    setApp(app.id, { step: 'sending', sent: JSON.stringify(sent) })
    const result = await submitForm(page, frame)
    const shot = await shoot(page, app.id)
    if (result === 'applied') return setApp(app.id, { status: 'applied', reason: '', step: '', shot, applied_at: Date.now() })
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

function closeJob(app: Application, job: Job) {
  run('update jobs set closed = 1 where id = ?', job.id)
  setApp(app.id, { status: 'skipped', reason: 'This job is closed.' })
}

const lastStart = new Map<string, number>()

// newest job first, with a pause between applications to the same hiring system
function takeNext(): { app: Application; job: Job } | null {
  const s = getSettings()
  if (s.paused || appliedToday() >= s.dailyLimit) return null
  const busy = new Set(all<{ company: string }>(`select j.company from applications a join jobs j on j.id = a.job_id where a.status = 'running'`).map((r) => r.company))
  const rows = all<{ id: number; job_id: number; ats: string; company: string }>(
    `select a.id, a.job_id, j.ats, j.company from applications a join jobs j on j.id = a.job_id where a.status = 'queued' and a.assist = 0 and a.created_at <= ? order by j.posted_at desc limit 200`, Date.now() - UNDO_MS)
  const now = Date.now()
  const next = rows.find((r) => !busy.has(r.company) && now - (lastStart.get(r.ats) || 0) >= s.gapSeconds * 1000)
  if (!next) return null
  lastStart.set(next.ats, now)
  setApp(next.id, { status: 'running', step: 'filling' })
  return { app: get<Application>('select * from applications where id = ?', next.id)!, job: get<Job>('select * from jobs where id = ?', next.job_id)! }
}

// The window where the person finishes a job. Every page gets a small "Fill my details" button
const pageApp = new WeakMap<Page, number>()

const HELPER = (name: string) => `(() => {
  const call = window['${name}']; delete window['${name}']
  if (!call || window.top !== window || !/^https?:/.test(location.protocol)) return
  const add = () => {
    if (document.querySelector('job-hunt-helper')) return
    const host = document.createElement('job-hunt-helper'), root = host.attachShadow({ mode: 'closed' })
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647'
    root.innerHTML = '<style>div{display:flex;gap:8px;padding:8px;border-radius:14px;background:#2b1838;font:500 14px system-ui;box-shadow:0 6px 24px #2b183866}button{border:0;border-radius:8px;padding:10px 14px;font:inherit;cursor:pointer;color:#fff;background:#d6246e}button+button{background:#ffffff24}</style><div><button>Fill my details</button><button>Mark as applied</button></div>'
    const [fill, done] = root.querySelectorAll('button')
    fill.onclick = async (e) => { if (!e.isTrusted) return; fill.textContent = 'Filling...'; fill.textContent = await call('fill') }
    done.onclick = async (e) => { if (!e.isTrusted) return; done.textContent = await call('done') }
    document.documentElement.append(host)
  }
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add()
})()`

async function fillPage(page: Page, id: number) {
  const app = get<Application>('select * from applications where id = ?', id)!, job = get<Job>('select * from jobs where id = ?', app.job_id)!
  const frame = await findForm(page, 3000)
  if (!frame || frame === 'closed') return 'No form on this page'
  const { missing, sent } = await fillForm(frame, contextFor(job), { resume: resumeFile() }, true)
  await highlight(frame, missing, job.company)
  setApp(id, { sent: JSON.stringify(sent) })
  return missing.length ? `Filled. ${missing.length} left for you` : 'Filled. Check it and submit'
}

const finish = (id: number) => setApp(id, { status: 'applied', reason: '', step: '', missing: '[]', applied_at: Date.now() })

export async function assist(app: Application, job: Job) {
  const name = `jh${crypto.randomUUID().replaceAll('-', '')}`
  const c = await openWindow(async (w) => {
    await w.exposeBinding(name, async ({ page }, what: string) => {
      const id = pageApp.get(page)
      if (!id || isOffLimits(page.url())) return 'Not available here'
      if (what === 'done') { finish(id); return 'Marked as applied' }
      return fillPage(page, id).catch(() => 'Could not fill this page')
    })
    await w.addInitScript(HELPER(name))
    // links that open in a new tab still belong to the same job
    w.on('page', async (p) => { const from = await p.opener(); const id = from && pageApp.get(from); if (id) pageApp.set(p, id) })
  })
  const page = await c.newPage()
  pageApp.set(page, app.id)
  await page.goto(job.apply_url || job.url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
  await page.bringToFront()
  if (job.ats) await fillPage(page, app.id).catch(() => {})
  // notice when the person has sent it
  const watch = setInterval(async () => {
    if (page.isClosed()) return clearInterval(watch)
    if (await isDone(page).catch(() => false)) { clearInterval(watch); finish(app.id) }
  }, 1500)
}

const store = globalThis as unknown as { jobHuntWorker?: boolean }

export function startWorker() {
  if (store.jobHuntWorker) return
  store.jobHuntWorker = true
  // left over from the last time the app was closed
  run(`update applications set status = 'needs_you', step = 'unconfirmed', reason = ? where status = 'running' and step = 'sending'`, REASONS.unconfirmed)
  run(`update applications set status = 'queued', step = '' where status = 'running'`)

  let active = 0, idleSince = 0
  const tick = async () => {
    for (const app of all<Application>('select * from applications where assist = 1')) {
      setApp(app.id, { assist: 0 })
      const job = get<Job>('select * from jobs where id = ?', app.job_id)!
      assist(app, job).catch((e) => setApp(app.id, { reason: `The window could not be opened. ${String(e.message).split('\n')[0]}` }))
    }
    while (active < getSettings().parallel) {
      const next = takeNext()
      if (!next) break
      active++
      applyOnce(next.app, next.job).catch((e) => setApp(next.app.id, { status: 'failed', reason: String(e) })).finally(() => { active-- })
    }
    if (active) idleSince = 0
    else if (!idleSince) idleSince = Date.now()
    else if (Date.now() - idleSince > 60_000) { idleSince = Infinity; await closeHidden() }
  }
  void (async () => { for (;;) { await tick().catch((e) => console.error('queue', e)); await sleep(1000) } })()
}
