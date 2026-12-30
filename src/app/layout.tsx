import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import { Shell } from './nav'
import { PwaController } from './pwa'
import { Toasts } from './ui'

export const metadata: Metadata = {
  title: 'Job Hunt',
  description: 'Find recent jobs and apply to them in bulk',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Job Hunt', statusBarStyle: 'default' },
}
export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f4f1f8' }, { media: '(prefers-color-scheme: dark)', color: '#120b19' }],
}

// runs before the page is drawn, so dark mode and a closed sidebar don't flash
const LOOK = `(() => {
  const html = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)')
  const read = (k) => { try { return localStorage.getItem(k) } catch { return null } }
  const theme = () => { html.dataset.theme = read('job-hunt-theme') || (dark.matches ? 'dark' : 'light') }
  theme()
  dark.addEventListener('change', theme)
  html.dataset.side = read('job-hunt-side') || 'open'
})()`

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: LOOK }} /></head>
      <body>
        <PwaController />
        <Shell>{children}</Shell>
        <Toasts />
      </body>
    </html>
  )
}
