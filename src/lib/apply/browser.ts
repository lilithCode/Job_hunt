import fs from 'node:fs'
import path from 'node:path'
import { chromium, type Browser, type BrowserContext } from 'playwright-core'
import { DATA_DIR } from '../db.ts'

const PATHS = [
  process.env.BROWSER_PATH, '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
]
export const browserPath = () => PATHS.find((p) => p && fs.existsSync(p))

function need() {
  const p = browserPath()
  if (!p) throw new Error('Chrome was not found. Install Google Chrome or set BROWSER_PATH.')
  return p
}

const store = globalThis as unknown as { jobHuntHidden?: Promise<Browser>; jobHuntWindow?: Promise<BrowserContext> }

// hidden browser for the queue. The promise is stored right away so jobs starting together share one
export function hiddenBrowser(): Promise<Browser> {
  return (store.jobHuntHidden ??= (async () => {
    const b = await chromium.launch({ executablePath: need(), headless: true })
    b.on('disconnected', () => { store.jobHuntHidden = undefined })
    return b
  })().catch((e) => { store.jobHuntHidden = undefined; throw e }))
}
export async function closeHidden() {
  const b = await store.jobHuntHidden?.catch(() => null)
  await b?.close().catch(() => {})
}

// a normal window for jobs the person finishes. It keeps its own logins in the data folder
export async function openWindow(setup: (c: BrowserContext) => Promise<void>): Promise<BrowserContext> {
  return (store.jobHuntWindow ??= (async () => {
    const c = await chromium.launchPersistentContext(path.join(DATA_DIR, 'browser'), { executablePath: need(), headless: !!process.env.JOB_HUNT_HIDE_WINDOW, viewport: null })
    c.on('close', () => { store.jobHuntWindow = undefined })
    await setup(c)
    return c
  })().catch((e) => { store.jobHuntWindow = undefined; throw e }))
}

export async function closeWindow() {
  const c = await store.jobHuntWindow?.catch(() => null)
  await c?.close().catch(() => {})
  store.jobHuntWindow = undefined
}
