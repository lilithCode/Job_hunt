import { NextResponse, type NextRequest } from 'next/server'

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
// one extra private address, like a Tailscale one, so your own phone can open the app
const EXTRA = process.env.JOB_HUNT_HOST

// The app holds personal data and can send applications, so other websites must not be able to call it
export function proxy(req: NextRequest) {
  const host = req.headers.get('host') || '', origin = req.headers.get('origin')
  const extra = !!EXTRA && host === EXTRA
  const site = req.headers.get('sec-fetch-site')
  const foreign = (origin && origin !== `${extra ? 'https' : 'http'}://${host}`) || (site && !['same-origin', 'none'].includes(site) && req.nextUrl.pathname.startsWith('/api'))
  if (!(LOCAL.test(host) || extra) || foreign) return new NextResponse('Not allowed', { status: 403 })
  return NextResponse.next()
}
