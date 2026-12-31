'use client'
import { CircleAlert, CircleCheck, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'

export function Heading({ title, about, extra, children }: { title: string; about?: ReactNode; extra?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className="text-[1.875rem] leading-9 font-bold tracking-[-0.015em] md:text-[2.125rem] md:leading-10">{title}</h1>{extra}</div>
        {about && <p className="mt-0.5 text-soft">{about}</p>}
      </div>
      {children && <div className="flex w-full flex-wrap items-center gap-2 *:grow sm:w-auto sm:*:grow-0">{children}</div>}
    </header>
  )
}

// grey rows in the shape of the page while it loads
export function Loading({ title, error }: { title: string; error?: string }) {
  return (
    <>
      <Heading title={title} />
      {error ? <Notice>{error}</Notice> : (
        <div role="status" className="surface divide-y divide-line">
          <span className="sr-only">Loading</span>
          {[60, 45, 70, 50, 65, 40].map((w) => (
            <div key={w} className="grid animate-pulse gap-2.5 px-4 py-4 sm:px-5" aria-hidden><span className="h-3.5 rounded bg-line" style={{ width: `${w}%` }} /><span className="h-3 rounded bg-line/70" style={{ width: `${w / 2}%` }} /></div>
          ))}
        </div>
      )}
    </>
  )
}

export const Notice = ({ children }: { children: ReactNode }) => <div role="alert" className="mb-4 rounded-xl bg-wait-wash px-4 py-3 text-wait">{children}</div>

export function Empty({ icon: Icon, title, about, children }: { icon: LucideIcon; title: string; about?: ReactNode; children?: ReactNode }) {
  return (
    <div className="grid justify-items-center rounded-2xl border border-dashed border-line-strong px-6 py-10 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-fresh-wash text-fresh-deep"><Icon className="size-5" aria-hidden /></span>
      <p className="mt-4 font-display text-base font-semibold">{title}</p>
      {about && <p className="mt-1 max-w-sm text-[13px] text-soft">{about}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  )
}

// a sideways row that starts with the chosen button in view
export function Strip({ className = '', children, ...rest }: { className?: string; children: ReactNode; role?: string; 'aria-label': string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current, on = el?.querySelector<HTMLElement>('[aria-pressed="true"], [aria-selected="true"]')
    if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2
  }, [])
  return <div ref={box} className={`strip ${className}`} {...rest}>{children}</div>
}

type Toast = { id: number; text: ReactNode; bad: boolean }
const NONE: Toast[] = [], heard = new Set<() => void>()
let list = NONE, next = 1
const put = (l: Toast[]) => { list = l; heard.forEach((f) => f()) }
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f) } }
const close = (id: number) => put(list.filter((t) => t.id !== id))

export function toast(text: ReactNode, bad = false) {
  const id = next++
  put([...list.slice(-2), { id, text, bad }])
  setTimeout(() => close(id), bad ? 10_000 : 6000)
}
export const oops = (e: unknown) => toast((e as Error).message, true)

export function Toasts() {
  const items = useSyncExternalStore(listen, () => list, () => NONE)
  return (
    <div aria-live="polite" className="toasts pointer-events-none fixed inset-x-4 bottom-4 z-40 grid justify-items-end gap-2 pb-[env(safe-area-inset-bottom)] sm:left-auto sm:w-96">
      {items.map((t) => (
        <div key={t.id} className="toast surface pointer-events-auto flex w-full items-start gap-3 py-2 pr-2 pl-4 float">
          {t.bad ? <CircleAlert className="mt-2 size-4 shrink-0 text-bad" aria-hidden /> : <CircleCheck className="mt-2 size-4 shrink-0 text-sent" aria-hidden />}
          <div className="min-w-0 grow py-1.5 text-[13px] font-medium">{t.text}</div>
          <button className="btn-icon size-8!" onClick={() => close(t.id)} aria-label="Close message"><X className="size-4" aria-hidden /></button>
        </div>
      ))}
    </div>
  )
}
