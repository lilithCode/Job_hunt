'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useApi } from './api'

export type Status = { counts: Record<string, number>; questions: number; paused: boolean; reading: boolean; jobs: number; readAt: number }

const ICONS: Record<string, string> = {
  Jobs: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', Applications: 'm4 12 16-7-6 16-3-7z', Questions: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 18v.01',
  Profile: 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M5 20c0-4 3-6 7-6s7 2 7 6', Settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
}

export function Nav() {
  const path = usePathname()
  const { data, error } = useApi<Status>('status', 3000)
  const badge: Record<string, number> = { Questions: data?.questions || 0, Applications: data?.counts.needs_you || 0 }
  const links = [['Jobs', '/'], ['Applications', '/applications'], ['Questions', '/questions'], ['Profile', '/profile'], ['Settings', '/settings']]
  return (
    <>
      {error && <p role="alert" className="bg-ink px-4 py-2 text-center text-white">{error}</p>}
      <header className="mx-auto flex w-full max-w-5xl items-center gap-8 px-4 pt-5 sm:px-6">
        <Link href="/" className="font-display text-xl font-bold">Job Hunt</Link>
        <nav aria-label="Pages" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-sheet pb-[env(safe-area-inset-bottom)] md:static md:flex md:gap-1 md:border-0 md:bg-transparent md:pb-0">
          {links.map(([name, href]) => {
            const here = path === href
            return (
              <Link key={href} href={href} aria-current={here ? 'page' : undefined}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs md:min-h-11 md:flex-row md:rounded-lg md:px-3 md:text-base ${here ? 'font-semibold text-fresh-deep md:bg-sheet md:text-ink' : 'text-soft hover:text-ink'}`}>
                <svg viewBox="0 0 24 24" className="size-5 md:hidden" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[name]} /></svg>
                {name}
                {badge[name] > 0 && <span className="absolute top-1 left-1/2 ml-2 min-w-5 rounded-full bg-fresh px-1.5 text-center text-xs font-semibold text-white md:static md:ml-2">{badge[name]}<span className="sr-only"> waiting for you</span></span>}
              </Link>
            )
          })}
        </nav>
        <Working s={data} />
      </header>
    </>
  )
}

function Working({ s }: { s: Status | null }) {
  if (!s) return null
  const left = (s.counts.queued || 0) + (s.counts.running || 0)
  const text = left ? (s.paused ? `Paused, ${left} left` : `Applying, ${left} left`) : s.reading ? 'Reading job sites' : ''
  return text ? (
    <Link href={left ? '/applications' : '/settings'} className="ml-auto flex items-center gap-2 text-sm text-soft hover:text-ink">
      {!s.paused && <span className="size-2 animate-pulse rounded-full bg-fresh" aria-hidden />}{text}
    </Link>
  ) : null
}
