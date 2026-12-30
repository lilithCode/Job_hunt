const UA = 'JobHunt/0.1 (personal job search app)'

async function request(url: string, headers: Record<string, string>) {
  const host = new URL(url).hostname
  let r: Response
  try {
    r = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(40_000) })
  } catch (e) {
    throw new NetworkError(host, e)
  }
  if (!r.ok && r.status !== 304) {
    const body = await r.text().catch(() => '')
    throw new HttpError(r.status, host, body)
  }
  return r
}

export const getText = async (url: string, headers: Record<string, string> = {}) => (await request(url, headers)).text()

// asks for a page only if it changed since last time. No data means nothing changed
export async function getChanged<T>(url: string, etag = ''): Promise<{ data?: T; etag: string }> {
  // without the cache-control line, Lever sends the whole page again
  const r = await request(url, etag ? { 'if-none-match': etag, 'cache-control': 'max-age=0' } : {})
  if (r.status === 304) return { etag }
  return { data: await r.json() as T, etag: r.headers.get('etag') || '' }
}

export const getJson = async <T>(url: string, headers?: Record<string, string>) => JSON.parse(await getText(url, headers)) as T

export class HttpError extends Error {
  status: number
  retryable: boolean
  constructor(status: number, host: string, body = '') {
    const detail = responseDetail(body)
    super(`${host} returned HTTP ${status}${detail ? `: ${detail}` : ''}`)
    this.status = status
    this.retryable = status === 408 || status === 425 || status === 429 || status >= 500
  }
}

export class NetworkError extends Error {
  constructor(host: string, cause: unknown) {
    const e = cause as { name?: string; cause?: { code?: string } } | undefined
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
    super(timeout ? `${host} timed out; it will be retried.` : `Temporary network failure: ${host} could not be reached.`)
  }
}

const responseDetail = (body: string) => {
  if (!body) return ''
  try {
    const json = JSON.parse(body) as { message?: unknown; error?: unknown }
    const message = typeof json.message === 'string' ? json.message : typeof json.error === 'string' ? json.error : ''
    if (message) return message.replace(/\s+/g, ' ').slice(0, 160)
  } catch { /* non-JSON response */ }
  const text = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > 0 && !/^(<!doctype|<html)/i.test(text) ? text.slice(0, 120) : ''
}

export const isTemporaryFailure = (value: string) =>
  /temporary network failure|timed out|could not be reached|HTTP (408|425|429|5\d\d)/i.test(value)

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
