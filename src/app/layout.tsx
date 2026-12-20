import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import { Nav } from './nav'

export const metadata: Metadata = { title: 'Job Hunt', description: 'Find recent jobs and apply to them in bulk' }
export const viewport: Viewport = { themeColor: '#f2f0f7' }

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="pb-24 md:pb-16">
        <Nav />
        <main className="mx-auto w-full max-w-5xl px-4 sm:px-6">{children}</main>
      </body>
    </html>
  )
}
