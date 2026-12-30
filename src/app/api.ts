'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

export async function call<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const r = await fetch(`/api/${path}`, { method, body: form ? body : body === undefined ? undefined : JSON.stringify(body), headers: form || body === undefined ? undefined : { 'content-type': 'application/json' } })
  const data = await r.json().catch(() => ({}))
  // logged out on another device or after 30 days
  if (r.status === 401) location.href = '/login'
  if (!r.ok) throw new Error(data.error || 'The app did not answer. Check that it is still running.')
  return data
}

// loads data and, with `every`, keeps it up to date while the tab is visible
export function useApi<T>(path: string, every = 0) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const last = useRef('')
  const load = useCallback(async () => {
    try {
      const d = await call<T>(path), text = JSON.stringify(d)
      if (text !== last.current) { last.current = text; setData(d) }
      setError('')
    } catch (e) { setError((e as Error).message) }
  }, [path])
  useEffect(() => {
    void load()
    if (!every) return
    const t = setInterval(() => { if (!document.hidden) void load() }, every)
    return () => clearInterval(t)
  }, [load, every])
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
