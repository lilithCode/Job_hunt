import { SESSION_DAYS, whoIs, type Person } from './accounts.ts'
import { wake } from './awake.ts'
import { asPerson } from './db.ts'
import { bad } from './http.ts'
import { mustWait } from './usage.ts'

export const COOKIE = 'jh'
export const tokenOf = (req: Request) => req.headers.get('cookie')?.match(/(?:^|;\s*)jh=([\w-]+)/)?.[1]
export function cookie(req: Request, token: string) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.get('host') || '')
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_DAYS * 86_400 : 0}${local ? '' : '; Secure'}`
}

// Every route that touches someone's data goes through here. A test checks that none is left out
export const mine = <A extends unknown[]>(fn: (req: Request, me: Person, ...a: A) => Response | Promise<Response>) => async (req: Request, ...a: A): Promise<Response> => {
  const me = whoIs(tokenOf(req))
  if (!me) return bad('Log in first.', 401)
  // near a free limit the app rests. The owner can still look and change things
  if (!me.owner && mustWait(req.headers.get('host'))) return bad('Job Hunt is resting.', 503)
  const out = await asPerson(me.id, () => fn(req, me, ...a))
  if (req.method !== 'GET') wake(me.id)
  // nothing between the server and the person may keep a copy
  out.headers.set('cache-control', 'private, no-store')
  return out
}
