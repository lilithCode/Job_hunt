import { NextResponse, type NextRequest } from 'next/server'

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

// The app holds personal data and can send applications, so other websites must not be able to call it
export function proxy(req: NextRequest) {
  const host = req.headers.get('host') || '', origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  const foreign = (origin && origin !== `http://${host}`) || (site && !['same-origin', 'none'].includes(site) && req.nextUrl.pathname.startsWith('/api'))
  if (!LOCAL.test(host) || foreign) return new NextResponse('Not allowed', { status: 403 })
  return NextResponse.next()
}
