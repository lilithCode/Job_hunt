import { NextResponse, type NextRequest } from 'next/server'
import { allowed } from './lib/gate.ts'

const OPEN = /^\/(login|signup|reset|privacy|resting)$/

// The app holds personal data and can send applications, so other websites must not be able to call it
export function proxy(req: NextRequest) {
  const page = req.nextUrl.pathname, h = req.headers
  if (!allowed({ host: h.get('host') || '', origin: h.get('origin'), site: h.get('sec-fetch-site'), api: page.startsWith('/api') })) return new NextResponse('Not allowed', { status: 403 })
  // only saves showing an empty page. The real check is in every data route, see lib/session.ts
  const file = /^\/(_next|api)\/|\.\w+$/.test(page)
  if (!file && !OPEN.test(page) && !req.cookies.has('jh')) {
    // same host as the request, so it is sent as just /login and works behind the public address
    const login = req.nextUrl.clone()
    login.pathname = '/login'
    login.search = ''
    return NextResponse.redirect(login)
  }
  const res = NextResponse.next()
  // Vercel must not keep old pages after an update. Files in _next get a new name each time, so those are fine
  if (!page.startsWith('/_next/')) res.headers.set('Vercel-CDN-Cache-Control', 'no-store')
  return res
}
