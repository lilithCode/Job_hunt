import fs from 'node:fs'
import path from 'node:path'
import type { Frame, Page, Request } from 'playwright-core'
import { norm } from '../text.ts'
import type { Field, Missing } from '../types.ts'
import { cleanLabel, fillTemplate, pick, questionKey, resolve, type Ctx, type Value } from './answers.ts'

type Scanned = Field & { ids?: string[] }
type State = { url: string; done: boolean; closed: boolean; code: boolean; puzzle: boolean }
export type Sent = { label: string; value: string }
export type Files = { resume: string | null }

const SCRIPT = () => fs.readFileSync(path.join(/* turbopackIgnore: true */ process.cwd(), 'src/lib/apply/page-script.js'), 'utf8')

async function ask<T>(frame: Frame, name: 'scan' | 'state' | 'errors' | 'submitButton'): Promise<T> {
  if (!(await frame.evaluate('!!window.__jobHunt'))) await frame.evaluate(SCRIPT())
  return frame.evaluate(`window.__jobHunt.${name}()`) as Promise<T>
}
const at = (frame: Frame, id: string) => frame.locator(`[data-jh="${id}"]`).first()

// the form can be inside an iframe on company sites
export async function findForm(page: Page, wait = 20_000): Promise<Frame | 'closed' | null> {
  const end = Date.now() + wait
  do {
    let best: Frame | null = null, most = 1
    for (const frame of page.frames()) {
      const n = await ask<Scanned[] | null>(frame, 'scan').then((f) => f?.length || 0, () => 0)
      if (n > most) { best = frame; most = n }
    }
    if (best) return best
    const s = await ask<State>(page.mainFrame(), 'state').catch(() => null)
    if (s?.closed) return 'closed'
    await page.waitForTimeout(400)
  } while (Date.now() < end)
  return null
}

// Waits until the page can take a resume, then closes the cookie box that covers the form
export async function settle(page: Page) {
  await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => {})
  await page.locator('[data-ui="cookie-consent-decline"]').click({ timeout: 1500 }).catch(() => {})
}

// Ashby saves each answer as it is typed. Until that is done, new questions are missing and a click on Submit is lost
function watchSaves(page: Page) {
  const ours = (r: Request) => /^(xhr|fetch)$/.test(r.resourceType())
  let last = Date.now(), open = 0
  const began = (r: Request) => { if (ours(r)) { open++; last = Date.now() } }
  const ended = (r: Request) => { if (ours(r)) { open = Math.max(0, open - 1); last = Date.now() } }
  page.on('request', began).on('requestfinished', ended).on('requestfailed', ended)
  return {
    async quiet(still = 2000, most = 15_000) {
      const start = Date.now()
      last = start
      while (Date.now() - start < most && (open || Date.now() - last < still)) await page.waitForTimeout(100)
    },
    stop: () => { page.off('request', began).off('requestfinished', ended).off('requestfailed', ended) },
  }
}

const options = (frame: Frame) => frame.locator('[role=option]:visible')

async function openList(frame: Frame, id: string, wait = 900) {
  await at(frame, id).click({ timeout: 4000 }).catch(() => at(frame, id).focus())
  await options(frame).first().waitFor({ timeout: wait }).catch(() => {})
  return (await options(frame).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && !/^no (options|results)/i.test(t))
}
const closeList = (frame: Frame, id: string) => at(frame, id).press('Escape').catch(() => {})

async function readFields(frame: Frame, lists: Map<string, string[]>) {
  const fields = (await ask<Scanned[] | null>(frame, 'scan')) || []
  for (const f of fields) {
    if (f.type !== 'combo') continue
    const key = f.name || f.label
    if (!lists.has(key)) {
      lists.set(key, await openList(frame, f.id))
      await closeList(frame, f.id)
    }
    f.options = lists.get(key)!
  }
  return fields
}

// true when the page really holds the value afterwards
async function put(frame: Frame, f: Scanned, value: Value, ctx: Ctx, files: Files): Promise<boolean> {
  const el = at(frame, f.id)
  if (f.type === 'file') {
    if (value === 'letter') {
      await el.setInputFiles({ name: 'Cover letter.txt', mimeType: 'text/plain', buffer: Buffer.from(fillTemplate(ctx.profile.coverLetter, ctx)) })
    } else {
      if (!files.resume) return false
      await el.setInputFiles(files.resume)
      // Greenhouse drops a file that comes before its uploader is ready, so check that the name shows up
      for (let i = 0; i < 3 && /greenhouse\.io/.test(frame.url()); i++) {
        if (await frame.getByText(path.basename(files.resume)).first().waitFor({ timeout: 5000 }).then(() => true, () => false)) break
        await el.setInputFiles(files.resume, { timeout: 3000 }).catch(() => {})
      }
    }
    return true
  }
  if (f.type === 'yesno') {
    await el.getByRole('button', { name: new RegExp(`^\\s*${value}\\s*$`, 'i') }).click()
    return true
  }
  if (f.type === 'radio' || f.type === 'checks' || f.type === 'checkbox') {
    const want = f.type === 'checkbox' ? [f.id] : [value].flat().map((v) => f.ids![f.options.indexOf(String(v))])
    for (const id of want) {
      const ok = await at(frame, id).evaluate((n) => {
        const i = n as HTMLInputElement
        const on = () => i.checked || !!i.closest('[aria-checked=true]')
        if (!on()) i.click()
        if (!on()) i.labels?.[0]?.click()
        return on()
      })
      if (!ok) return false
    }
    return true
  }
  if (f.type === 'select') {
    await el.selectOption({ label: String(value) })
    return true
  }
  if (f.type === 'combo') return chooseFromList(frame, f, String([value].flat()[0]), ctx)
  const text = String(value)
  const current = await el.inputValue().catch(() => null)
  if (current === text) return true
  await el.fill(text)
  return (await el.inputValue()) !== ''
}

async function chooseFromList(frame: Frame, f: Scanned, value: string, ctx: Ctx) {
  const click = async (names: string[], want: string | null) => {
    const i = want === null ? -1 : names.indexOf(want)
    if (i < 0) return false
    await options(frame).nth(i).click({ timeout: 4000 })
    return true
  }
  let names = await openList(frame, f.id)
  if (f.options.length && (await click(names, names.find((n) => n === value) ?? null))) return true
  // lists that only load once you type, like a city search
  const typed = value.split(',')[0].trim()
  await at(frame, f.id).fill('').catch(() => {})
  await at(frame, f.id).pressSequentially(typed, { delay: 25 })
  for (let i = 0; i < 12; i++) {
    await frame.page().waitForTimeout(350)
    names = (await options(frame).allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
    const hits = names.filter((n) => norm(n).includes(norm(typed)))
    const home = hits.filter((n) => norm(n).includes(norm(ctx.profile.country)))
    const best = pick(names, value) ?? home[0] ?? (hits.length === 1 ? hits[0] : null)
    if (best !== null && (await click(names, best))) return true
  }
  await closeList(frame, f.id)
  return false
}

const asMissing = (f: Field, company: string): Missing => ({ key: questionKey(f, company), label: cleanLabel(f.label, company), hint: f.hint, type: f.type, options: f.options })

// looks at a form without typing anything into it
export async function checkForm(frame: Frame, ctx: Ctx) {
  const fields = await readFields(frame, new Map())
  return { fields, missing: fields.filter((f) => resolve(f, ctx).kind === 'ask') }
}

// Checks every question first. Nothing is typed or uploaded while an answer is missing, unless `partial` is set
export async function fillForm(frame: Frame, ctx: Ctx, files: Files, partial = false) {
  const lists = new Map<string, string[]>(), missing = new Map<string, Missing>(), sent: Sent[] = [], done = new Set<string>()
  const check = (fields: Scanned[]) => {
    for (const f of fields) if (resolve(f, ctx).kind === 'ask') { const m = asMissing(f, ctx.company); missing.set(m.key, m) }
  }
  let fields = await readFields(frame, lists)
  check(fields)
  if (missing.size && !partial) return { missing: [...missing.values()], sent }

  const fillAll = async (todo: Scanned[]) => {
    for (const f of todo) {
      const out = resolve(f, ctx)
      done.add(f.id)
      if (out.kind !== 'fill') continue
      const ok = await put(frame, f, out.value, ctx, files).catch(() => false)
      if (ok) sent.push({ label: cleanLabel(f.label, ctx.company), value: f.type === 'file' ? (out.value === 'resume' ? path.basename(files.resume!) : 'Cover letter') : out.value === true ? 'Yes' : [out.value].flat().join(', ') })
      else if (f.required) { const m = asMissing(f, ctx.company); missing.set(m.key, m) }
    }
  }
  const saves = watchSaves(frame.page())
  // the resume goes first, because many sites read it and then overwrite the other fields
  const uploads = fields.filter((f) => f.type === 'file')
  if (uploads.length) {
    await fillAll(uploads)
    await frame.page().waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
  }
  // some answers make new questions appear, so look again after each round
  for (let round = 0; round < 3; round++) {
    fields = (await readFields(frame, lists)).filter((f) => !done.has(f.id))
    if (!fields.length) break
    if (round) check(fields)
    if (missing.size && !partial) break
    await fillAll(fields)
    await saves.quiet()
  }
  saves.stop()
  return { missing: [...missing.values()], sent }
}

export type SubmitResult = 'applied' | 'puzzle' | 'code' | 'unconfirmed' | 'no_button' | 'covered' | { errors: string[] }

export async function submitForm(page: Page, frame: Frame, wait = 30_000): Promise<SubmitResult> {
  const before = await ask<State>(frame, 'state')
  const id = await ask<string | null>(frame, 'submitButton')
  if (!id) return 'no_button'
  // a click that never landed means nothing was sent
  const clicked = await at(frame, id).click({ timeout: 10_000 }).then(() => true, (e) => /click action done/.test(String(e)))
  if (!clicked) return 'covered'
  const start = Date.now(), end = start + wait
  let last: string[] = []
  while (Date.now() < end) {
    await page.waitForTimeout(500)
    for (const f of new Set([frame, page.mainFrame()])) {
      const s = await ask<State>(f, 'state').catch(() => null)
      if (!s) continue
      if ((s.done && !before.done) || (s.url !== before.url && /confirmation|thank|success|submitted/i.test(s.url))) return 'applied'
      if (s.puzzle) return 'puzzle'
      if (s.code && !before.code) return 'code'
    }
    const now = await ask<string[]>(frame, 'errors').catch(() => [])
    // the same errors twice in a row means the form refused, not that it is still loading
    if (now.length && now.join() === last.join() && Date.now() > start + 4000) return { errors: now }
    last = now
  }
  return 'unconfirmed'
}

export const isDone = (page: Page) =>
  Promise.all(page.frames().map((f) => ask<State>(f, 'state').then((s) => s.done, () => false))).then((x) => x.some(Boolean))

export async function highlight(frame: Frame, missing: Missing[], company: string) {
  const fields = (await ask<Scanned[] | null>(frame, 'scan')) || []
  const keys = new Set(missing.map((m) => m.label))
  for (const f of fields.filter((x) => keys.has(cleanLabel(x.label, company)))) {
    await at(frame, f.id).evaluate((n) => { const b = (n.closest('fieldset,[data-field-path],.field-wrapper,.application-question') || n) as HTMLElement; b.style.outline = '2px solid #a81e0e'; b.style.outlineOffset = '4px' }).catch(() => {})
  }
}
