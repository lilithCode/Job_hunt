'use client'

import { useEffect, useState } from 'react'
import { call } from './api'
import { oops, toast } from './ui'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

declare global {
  interface Window { jobHuntInstallPrompt?: InstallPrompt }
}

export function PwaController() {
  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('PWA service worker', e))
    const set = (prompt?: InstallPrompt) => { window.jobHuntInstallPrompt = prompt; window.dispatchEvent(new Event('job-hunt-pwa-change')) }
    const onInstall = (event: Event) => { event.preventDefault(); set(event as InstallPrompt) }
    const onInstalled = () => set()
    window.addEventListener('beforeinstallprompt', onInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])
  return null
}

const device = async () => (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription() ?? null

// on log out, so the next person on this browser doesn't get someone else's alerts
export async function stopAlerts() {
  const sub = await device().catch(() => null)
  if (!sub) return
  await call('push', 'DELETE', { endpoint: sub.endpoint }).catch(() => {})
  await sub.unsubscribe().catch(() => {})
}

export function PwaControls() {
  const [installReady, setInstallReady] = useState(false), [installed, setInstalled] = useState(false)
  const [state, setState] = useState<'loading' | 'off' | 'on' | 'blocked' | 'unsupported'>('loading'), [busy, setBusy] = useState(false)

  useEffect(() => {
    const update = () => {
      setInstallReady(!!window.jobHuntInstallPrompt)
      setInstalled(window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)
    }
    update()
    if (!('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator)) setState('unsupported')
    else if (Notification.permission === 'denied') setState('blocked')
    else void device().then((sub) => setState(sub ? 'on' : 'off'), () => setState('off'))
    window.addEventListener('job-hunt-pwa-change', update)
    return () => window.removeEventListener('job-hunt-pwa-change', update)
  }, [])

  async function install() {
    const prompt = window.jobHuntInstallPrompt
    if (!prompt) return
    await prompt.prompt()
    if ((await prompt.userChoice).outcome === 'accepted') toast('Job Hunt was added to your browser.')
    window.jobHuntInstallPrompt = undefined
    setInstallReady(false)
  }

  async function enable() {
    setBusy(true)
    try {
      const answer = await Notification.requestPermission()
      if (answer !== 'granted') { if (answer === 'denied') setState('blocked'); return toast('Notifications were not turned on.', true) }
      const { key } = await call<{ key: string }>('push')
      const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      try { await call('push', 'POST', sub.toJSON()) } catch (e) { await sub.unsubscribe(); throw e }
      setState('on')
      toast('Notifications are on, even when Job Hunt is closed.')
    } catch (e) { oops(e) } finally { setBusy(false) }
  }
  async function disable() {
    await stopAlerts()
    setState('off')
    toast('Notifications are off on this device.')
  }

  return (
    <section className="surface flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4 @2xl:p-5">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Notifications</h2>
        <p className="mt-0.5 max-w-prose text-[13px] text-soft">{state === 'unsupported' ? 'This browser can\'t show them here. On an iPhone, add Job Hunt to your Home Screen first.' : state === 'blocked' ? 'They are blocked. Allow them for this site in your browser settings.' : 'New jobs and application updates on this device, even when the app is closed.'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {installReady && <button className="btn" onClick={install}>Add to browser</button>}
        {installed && <span className="pill bg-sent-wash text-sent">Installed</span>}
        {state === 'off' && <button className="btn btn-main" disabled={busy} onClick={enable}>{busy ? 'One moment...' : 'Turn on notifications'}</button>}
        {state === 'on' && <><span className="pill bg-sent-wash text-sent">On</span><button className="btn" onClick={disable}>Turn off</button></>}
      </div>
    </section>
  )
}
