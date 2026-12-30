import { NextResponse, type NextRequest } from 'next/server'

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
// the address people use, when it isn't this computer
const EXTRA = process.env.JOB_HUNT_HOST
// the public address in front of the server, like name.vercel.app
const PUBLIC = process.env.JOB_HUNT_PUBLIC
const OPEN = /^\/(login|signup|reset|privacy)$/

// The app holds personal data and can send applications, so other websites must not be able to call it
export function proxy(req: NextRequest) {
  const host = req.headers.get('host') || '', origin = req.headers.get('origin'), page = req.nextUrl.pathname
  const extra = !!EXTRA && host === EXTRA, home = `${extra ? 'https' : 'http'}://${host}`
  const site = req.headers.get('sec-fetch-site')
  const foreign = (origin && origin !== home && !(extra && PUBLIC && origin === `https://${PUBLIC}`)) || (site && !['same-origin', 'none'].includes(site) && page.startsWith('/api'))
  if (!(LOCAL.test(host) || extra) || foreign) return new NextResponse('Not allowed', { status: 403 })
  // only saves showing an empty page. The real check is in every data route, see lib/session.ts
  const file = /^\/(_next|api)\/|\.\w+$/.test(page)
  if (!file && !OPEN.test(page) && !req.cookies.has('jh')) {
    // same host as the request, so it is sent as just /login and works behind the public address
    const login = req.nextUrl.clone()
    login.pathname = '/login'
    login.search = ''
    return NextResponse.redirect(login)
  }
  return NextResponse.next()
}
