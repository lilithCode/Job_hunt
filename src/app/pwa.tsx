'use client'

import { useEffect, useState } from 'react'
import { toast } from './ui'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
type AppEvent = { id: number; status: string; title: string; company: string; reason: string; confirmed: number; updated_at: number }
type JobEvent = { id: number; title: string; company: string }
type NotificationUpdate = { cursor: number; applications: AppEvent[]; closedJobs: JobEvent[]; closedJobCount: number; jobs: JobEvent[]; jobCount: number }

declare global {
  interface Window { jobHuntInstallPrompt?: InstallPrompt }
}

const enabledKey = 'job-hunt-notifications-enabled'
const cursorKey = 'job-hunt-notifications-cursor'
const statusesKey = 'job-hunt-notification-statuses'
const shownKey = 'job-hunt-notification-events'

async function notify(title: string, body: string, url: string, tag: string) {
  const registration = await navigator.serviceWorker.ready
  await registration.showNotification(title, { body, icon: '/icon.svg', badge: '/icon.svg', tag, data: { url } })
}

export function PwaController() {
  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('PWA service worker', e))

    const onInstall = (event: Event) => {
      event.preventDefault()
      window.jobHuntInstallPrompt = event as InstallPrompt
      window.dispatchEvent(new Event('job-hunt-pwa-change'))
    }
    const onInstalled = () => {
      window.jobHuntInstallPrompt = undefined
      window.dispatchEvent(new Event('job-hunt-pwa-change'))
    }
    window.addEventListener('beforeinstallprompt', onInstall)
    window.addEventListener('appinstalled', onInstalled)

    let checking = false
    const check = async () => {
      if (checking || localStorage.getItem(enabledKey) !== 'yes' || !('Notification' in window) || Notification.permission !== 'granted') return
      checking = true
      try {
        const since = Number(localStorage.getItem(cursorKey) || Date.now())
        const response = await fetch(`/api/notifications?since=${since}`, { cache: 'no-store' })
        if (!response.ok) return
        const update = await response.json() as NotificationUpdate
        const statuses = JSON.parse(localStorage.getItem(statusesKey) || '{}') as Record<string, string>
        const shown = new Set(JSON.parse(localStorage.getItem(shownKey) || '[]') as string[])
        for (const app of update.applications) {
          const key = String(app.id), current = `${app.status}:${app.confirmed}`, before = statuses[key]
          if (before !== current) {
            const eventKey = `app:${app.id}:${app.status}:${app.updated_at}`
            if (!shown.has(eventKey)) {
              const labels: Record<string, string> = { queued: 'In the queue', running: 'Application started', applied: app.confirmed ? 'Submission confirmed' : 'Marked submitted', needs_answers: 'Your answer is needed', needs_you: 'Your attention is needed', failed: 'Application stopped', skipped: 'Job closed' }
              const detail = app.reason ? `. ${app.reason}` : ''
              await notify(labels[app.status] || 'Application updated', `${app.title} at ${app.company}${detail}`, '/applications', eventKey)
              shown.add(eventKey)
            }
          }
          statuses[key] = current
        }
        if (update.closedJobCount > 0) {
          const example = update.closedJobs.slice(0, 2).map((job) => `${job.title} at ${job.company}`).join(' · ')
          await notify(`${update.closedJobCount} job ${update.closedJobCount === 1 ? 'posting has' : 'postings have'} closed`, example || 'Check Applications for affected listings.', '/applications', `closed:${update.cursor}`)
        }
        if (update.jobCount > 0) {
          const example = update.jobs.slice(0, 2).map((job) => `${job.title} at ${job.company}`).join(' · ')
          const eventKey = `jobs:${update.cursor}`
          await notify(`${update.jobCount} new ${update.jobCount === 1 ? 'job' : 'jobs'} found`, example || 'Open Job Hunt to see what was found.', '/', eventKey)
          shown.add(eventKey)
        }
        localStorage.setItem(statusesKey, JSON.stringify(statuses))
        localStorage.setItem(shownKey, JSON.stringify([...shown].slice(-200)))
        localStorage.setItem(cursorKey, String(update.cursor))
      } catch (e) {
        console.warn('Job Hunt notifications', e)
      } finally {
        checking = false
      }
    }
    const timer = window.setInterval(() => { void check() }, 15_000)
    const visible = () => { if (!document.hidden) void check() }
    const enabled = () => { void check() }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('job-hunt-notification-enabled', enabled)
    void check()
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('job-hunt-notification-enabled', enabled)
      window.removeEventListener('beforeinstallprompt', onInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])
  return null
}

export function PwaControls() {
  const [installReady, setInstallReady] = useState(false)
  const [installed, setInstalled] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const [permission, setPermission] = useState<'default' | 'granted' | 'denied' | 'unsupported'>('default')

  useEffect(() => {
    const update = () => {
      setInstallReady(!!window.jobHuntInstallPrompt)
      setInstalled(window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)
    }
    update()
    setPermission('Notification' in window ? Notification.permission : 'unsupported')
    setEnabled(localStorage.getItem(enabledKey) === 'yes')
    window.addEventListener('job-hunt-pwa-change', update)
    return () => window.removeEventListener('job-hunt-pwa-change', update)
  }, [])

  async function install() {
    const prompt = window.jobHuntInstallPrompt
    if (!prompt) return
    await prompt.prompt()
    const result = await prompt.userChoice
    if (result.outcome === 'accepted') toast('Job Hunt was added to your browser.')
    window.jobHuntInstallPrompt = undefined
    setInstallReady(false)
  }

  async function enable() {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setPermission('unsupported')
      return
    }
    const result = await Notification.requestPermission()
    setPermission(result)
    if (result !== 'granted') {
      toast(result === 'denied' ? 'Notifications are blocked in your browser settings.' : 'Notifications were not enabled.', true)
      return
    }
    try {
      const response = await fetch('/api/notifications?baseline=1', { cache: 'no-store' })
      if (!response.ok) throw new Error('Could not connect to the app.')
      const baseline = await response.json() as { cursor: number }
      localStorage.setItem(cursorKey, String(baseline.cursor))
      localStorage.setItem(statusesKey, '{}')
      localStorage.setItem(shownKey, '[]')
      localStorage.setItem(enabledKey, 'yes')
      setEnabled(true)
      window.dispatchEvent(new Event('job-hunt-notification-enabled'))
      toast('Notifications are on while Job Hunt is open in your browser.')
    } catch (e) {
      toast((e as Error).message, true)
    }
  }

  function disable() {
    localStorage.removeItem(enabledKey)
    setEnabled(false)
    toast('Notifications are off for Job Hunt.')
  }

  return (
    <section className="surface flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4 @2xl:p-5">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Notifications</h2>
        <p className="mt-0.5 max-w-prose text-[13px] text-soft">Get application and new job updates in your browser.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {installReady && <button className="btn" onClick={install}>Add to browser</button>}
        {installed && <span className="pill bg-sent-wash text-sent">Installed</span>}
        {!installReady && !installed && <span className="text-[13px] text-soft">Install from your browser menu.</span>}
        {permission !== 'unsupported' && (!enabled || permission !== 'granted') && <button className="btn btn-main" disabled={permission === 'denied'} onClick={enable}>{permission === 'denied' ? 'Allow notifications in browser settings' : permission === 'granted' ? 'Enable notification tracking' : 'Turn on notifications'}</button>}
        {permission === 'granted' && enabled && <span className="pill bg-sent-wash text-sent">Notifications enabled</span>}
        {permission === 'granted' && enabled && <button className="btn" onClick={disable}>Turn off notifications</button>}
      </div>
      {permission === 'unsupported' && <p className="text-[13px] text-soft">This browser does not support web notifications.</p>}
    </section>
  )
}
