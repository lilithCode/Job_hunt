'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

export async function call<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const r = await fetch(`/api/${path}`, { method, body: form ? body : body === undefined ? undefined : JSON.stringify(body), headers: form || body === undefined ? undefined : { 'content-type': 'application/json' } })
  const data = await r.json().catch(() => ({}))
  // logged out on another device or after 30 days
  if (r.status === 401) location.href = '/login'
  // close to a free limit, see lib/usage.ts
  if (r.status === 503) location.href = '/resting'
  if (!r.ok) throw new Error(data.error || 'The app did not answer. Check that it is still running.')
  return data
}

// loads data and, with `every`, keeps it up to date while the tab is visible. Every call counts for the free limits, so ask often only while something moves
export function useApi<T>(path: string, every: number | ((d: T | null) => number) = 0) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const last = useRef(''), at = useRef(0)
  const wait = typeof every === 'number' ? every : every(data)
  const load = useCallback(async () => {
    at.current = Date.now()
    try {
      const d = await call<T>(path), text = JSON.stringify(d)
      if (text !== last.current) { last.current = text; setData(d) }
      setError('')
    } catch (e) { setError((e as Error).message) }
  }, [path])
  useEffect(() => {
    if (!at.current) void load()
    if (!wait) return
    const look = () => { if (!document.hidden && Date.now() - at.current >= wait - 100) void load() }
    const t = setInterval(look, wait)
    // back on this tab after a while
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [load, wait])
  return { data, error, load, setData }
}

export function ago(t: number, dateOnly = false) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000))
  if (dateOnly && m < 2880) return m < 1440 ? 'Today' : 'Yesterday'
  if (m < 1) return 'Now'
  if (m < 60) return `${m} min`
  if (m < 1440) return `${Math.round(m / 60)} hr`
  const d = Math.round(m / 1440)
  return `${d} day${d === 1 ? '' : 's'}`
}

export const since = (t: number) => (ago(t) === 'Now' ? 'just now' : `${ago(t)} ago`)

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

// Opens one job for the person. A tab has to open right on the click, or the browser may block it
export async function openJob(id: number, outside: boolean) {
  const tab = outside ? window.open('', '_blank') : null
  if (tab) tab.opener = null
  try {
    const { link } = await call<{ link: string | null }>('apply', 'POST', { open: id })
    if (link && tab) tab.location.href = link
    else if (link) window.open(link, '_blank', 'noreferrer')
    else tab?.close()
    return link
  } catch (e) {
    tab?.close()
    throw e
  }
}

// "Afghanistan, Albania, Algeria and 120 more" instead of every country a job is open to
export function shortPlace(place: string, keep = 4) {
  const parts = place.split(/,\s*/)
  return parts.length > keep + 2 ? `${parts.slice(0, keep).join(', ')} and ${parts.length - keep} more` : place
}
