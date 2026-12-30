import { AccountError, changePassword, limit, logIn, logOut, removePerson, resetPassword, signUp, whoIs } from '@/lib/accounts.ts'
import { awake } from '@/lib/awake.ts'
import { bad, ok } from '@/lib/http.ts'
import { cookie, tokenOf } from '@/lib/session.ts'

const signedIn = (req: Request, token: string) => Response.json({ ok: true }, { headers: { 'set-cookie': cookie(req, token), 'cache-control': 'private, no-store' } })

// the only route that works without a login
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>, token = tokenOf(req), me = whoIs(token)
  try {
    if (b.action === 'signup') {
      if (process.env.JOB_HUNT_SIGNUP === 'closed') return bad('New accounts are closed right now.', 403)
      limit('signup', 60, 60)
      return signedIn(req, await signUp(b.email, b.password))
    }
    if (b.action === 'login') return signedIn(req, await logIn(b.email, b.password))
    if (b.action === 'reset') { limit('reset', 60, 60); return signedIn(req, await resetPassword(b.token, b.password)) }
    if (b.action === 'logout') { if (token) logOut(token); return signedIn(req, '') }
    if (!me) return bad('Log in first.', 401)
    if (b.action === 'password') return signedIn(req, await changePassword(me, b.old, b.password))
    if (b.action === 'delete') { await removePerson(me, b.password); awake.delete(me.id); return signedIn(req, '') }
    return bad('Unknown action.')
  } catch (e) {
    if (e instanceof AccountError) return bad(e.message)
    console.error('account', e)
    return bad('Something went wrong. Try again.', 500)
  }
}
