const UA = 'JobHunt/0.1 (personal job search app)'

export async function getText(url: string, headers: Record<string, string> = {}) {
  const r = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(40_000) })
  if (!r.ok) throw new HttpError(r.status, new URL(url).hostname)
  return r.text()
}

export const getJson = async <T>(url: string, headers?: Record<string, string>) => JSON.parse(await getText(url, headers)) as T

export class HttpError extends Error {
  status: number
  constructor(status: number, host: string) {
    super(`${host} answered ${status}`)
    this.status = status
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
