'use client'
import { BriefcaseBusiness, CircleHelp, Menu, Moon, PanelLeft, Radar, Send, Settings, Sun, UserRound, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { since, useApi } from './api'
import { Logo, Mark } from './logo'

export type Status = { email: string; counts: Record<string, number>; questions: number; replies: number; paused: boolean; auto: boolean; reading: boolean; rest: { all: boolean; link: boolean; back: string }; jobs: number; readAt: number }

const MAIN: [string, string, LucideIcon][] = [['Jobs', '/', BriefcaseBusiness], ['Applications', '/applications', Send], ['Tracking', '/tracking', Radar], ['Questions', '/questions', CircleHelp]]
const MORE: [string, string, LucideIcon][] = [['Profile', '/profile', UserRound], ['Settings', '/settings', Settings]]

export function Shell({ children }: { children: ReactNode }) {
  return /^\/(login|signup|reset|privacy|resting)$/.test(usePathname()) ? children : <Frame>{children}</Frame>
}

// asked once here, and shared with the pages
const Now = createContext<{ data: Status | null; load: () => Promise<void> }>({ data: null, load: async () => {} })
export const useStatus = () => useContext(Now)
const moving = (s: Status | null) => (s && !s.paused && (s.counts.queued || s.counts.running) ? 4000 : s?.reading ? 15_000 : 30_000)

function Frame({ children }: { children: ReactNode }) {
  const { data, error, load } = useApi<Status>('status', moving)
  const menu = useRef<HTMLDialogElement>(null)
  const waiting = (data?.questions || 0) + (data?.counts.needs_you || 0) + (data?.replies || 0)

  // turning a tablet sideways shows the sidebar, so the menu isn't needed
  useEffect(() => {
    const wide = matchMedia('(min-width: 768px)'), shut = () => menu.current?.close()
    wide.addEventListener('change', shut)
    return () => wide.removeEventListener('change', shut)
  }, [])

  return (
    <div className="flex min-h-dvh">
      <aside className="side cherry sticky top-0 hidden h-dvh w-60 shrink-0 flex-col md:flex closed:w-16"><Side s={data} /></aside>
      <dialog ref={menu} aria-label="Menu" className="drawer cherry md:hidden" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
        <div className="side flex h-full flex-col"><Side s={data} close={() => menu.current?.close()} /></div>
      </dialog>

      <div className="min-w-0 grow">
        <header className="topbar sticky top-0 z-30">
          {(data?.rest.all || data?.rest.link) && <p role="status" className="bg-wait-wash px-4 py-2 text-center text-[13px] text-wait">{data.rest.all ? 'Job Hunt stopped to stay in the free limit.' : 'The public link is closed for visitors to stay in the free limit.'} It starts again by itself around {data.rest.back}. <Link href="/settings#limits" className="underline underline-offset-4">See the limits</Link></p>}
          {error && <p role="alert" className="bg-bad-wash px-4 py-2 text-center text-bad">{error}</p>}
          <div className="flex h-14 items-center gap-1.5 px-4 sm:px-6 lg:px-8">
            <button className="btn-icon relative -ml-2.5 md:hidden" aria-label="Open menu" onClick={() => menu.current?.showModal()}>
              <Menu className="size-5" aria-hidden />
              {waiting > 0 && <span className="absolute top-2.5 right-2.5 size-2 rounded-full bg-cream ring-2 ring-band"><span className="sr-only">{waiting} waiting for you</span></span>}
            </button>
            <button className="btn-icon -ml-2 hidden md:grid" aria-label="Show or hide the sidebar" onClick={toggleSide}><PanelLeft className="size-4" aria-hidden /></button>
            <Link href="/" className="md:hidden"><Logo className="text-lg! [&_svg]:size-7" /></Link>
            <div className="ml-auto flex min-w-0 items-center gap-1.5">
              <div className="min-w-0 md:hidden"><Working s={data} /></div>
              <button className="btn-icon -mr-2.5 md:-mr-2" aria-label="Switch between light and dark" onClick={toggleTheme}>
                <Sun className="hidden size-[18px] [[data-theme=dark]_&]:block" aria-hidden /><Moon className="size-[18px] [[data-theme=dark]_&]:hidden" aria-hidden />
              </button>
            </div>
          </div>
        </header>
        <main className="@container mx-auto w-full max-w-6xl px-4 pt-2 pb-10 sm:px-6 lg:px-8"><Now.Provider value={{ data, load }}>{children}</Now.Provider></main>
      </div>
    </div>
  )
}

function keep(key: string, value: string) { try { localStorage.setItem(key, value) } catch { /* private window */ } }
function toggleTheme() {
  const html = document.documentElement, theme = html.dataset.theme === 'dark' ? 'light' : 'dark'
  html.dataset.theme = theme
  keep('job-hunt-theme', theme)
}
function toggleSide() {
  const html = document.documentElement, side = html.dataset.side === 'closed' ? 'open' : 'closed'
  html.dataset.side = side
  keep('job-hunt-side', side)
}

function Side({ s, close }: { s: Status | null; close?: () => void }) {
  const path = usePathname()
  const badge: Record<string, number> = { Questions: s?.questions || 0, Applications: s?.counts.needs_you || 0, Tracking: s?.replies || 0 }
  // the phone menu always shows names, only the sidebar can close
  const hide = close ? '' : 'closed:hidden'
  const links = (list: typeof MAIN) => list.map(([name, href, Icon]) => (
    <Link key={href} href={href} onClick={close} title={name} aria-current={path === href ? 'page' : undefined} className={`side-link ${close ? '' : 'closed:justify-center closed:px-0'}`}>
      <Icon className="size-[18px] shrink-0 md:size-4" aria-hidden />
      <span className={close ? '' : 'closed:sr-only'}>{name}</span>
      {badge[name] > 0 && <span className={`ml-auto min-w-5 rounded-full bg-cream px-1.5 text-center text-[11px] leading-5 font-bold text-band in-aria-[current=page]:bg-band in-aria-[current=page]:text-cream ${close ? '' : 'closed:absolute closed:top-0 closed:right-0 closed:min-w-4 closed:px-1 closed:leading-4'}`}>{badge[name]}<span className="sr-only"> waiting for you</span></span>}
    </Link>
  ))
  return (
    <>
      <div className={`flex h-16 shrink-0 items-center gap-2.5 px-5 ${close ? '' : 'closed:justify-center closed:px-0'}`}>
        <Link href="/" onClick={close} className="flex items-center gap-2.5 font-display text-xl font-bold tracking-[-0.01em]">
          <Mark className="size-8 shrink-0" /><span className={close ? '' : 'closed:sr-only'}>Job Hunt</span>
        </Link>
        {close && <button className="btn-icon -mr-2 ml-auto" onClick={close} aria-label="Close menu"><X className="size-5" aria-hidden /></button>}
      </div>
      <nav aria-label="Pages" className="grid grow content-start gap-0.5 overflow-y-auto py-3 pl-2.5">
        <span className="side-mark" aria-hidden />
        {links(MAIN)}
        <hr className="mr-5 ml-3 my-3 border-cream/20" />
        {links(MORE)}
      </nav>
      {s && (
        <div className={`m-2.5 rounded-xl border border-cream/20 bg-cream/8 p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] text-xs text-cream/80 ${hide}`}>
          <Working s={s} close={close} rest={<span className="font-semibold text-cream">{s.readAt ? `Checked ${since(s.readAt)}` : 'Not checked yet'}</span>} />
          <p className="mt-1">{s.jobs.toLocaleString('en')} open jobs saved</p>
          <p className="mt-1 truncate" title={s.email}>{s.email}</p>
        </div>
      )}
    </>
  )
}

function Working({ s, close, rest = null }: { s: Status | null; close?: () => void; rest?: ReactNode }) {
  if (!s) return null
  const left = (s.counts.queued || 0) + (s.counts.running || 0)
  const text = left ? (s.paused ? `Paused, ${left} left` : `Applying, ${left} left`) : s.reading ? 'Reading job sites' : ''
  if (!text) return rest
  return (
    <Link href={left ? '/applications' : '/settings'} onClick={close} className={`pill max-w-full ${left && s.paused ? 'bg-wait-wash text-wait' : 'bg-fresh-wash text-fresh-deep'}`}>
      <span className={`size-1.5 shrink-0 rounded-full bg-current ${s.paused && left ? '' : 'animate-pulse'}`} aria-hidden /><span className="truncate">{text}</span>
    </Link>
  )
}
