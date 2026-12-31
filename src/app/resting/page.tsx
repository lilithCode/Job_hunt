import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { mustWait, restInfo } from '@/lib/usage.ts'
import { Logo } from '../logo'

export const metadata = { title: 'Resting, Job Hunt' }
export const dynamic = 'force-dynamic'

export default async function Resting() {
  if (!mustWait((await headers()).get('host'))) redirect('/')
  const { back, all } = restInfo()
  return (
    <main className="cherry flex min-h-dvh flex-col justify-between gap-10 px-6 py-8 md:p-14">
      <Logo />
      <div className="max-w-xl pb-[12vh]">
        <h1 className="text-[2.125rem] leading-[1.15] font-bold tracking-[-0.015em] md:text-[2.75rem]">Job Hunt is resting until around {back}</h1>
        <p className="mt-4 text-[15px] text-band-ink/85">It runs on free plans, and they are almost used up for now. It starts again by itself, and your profile and applications are safe.{all ? ' Nothing new is sent until then.' : ''}</p>
        <Link href="/" prefetch={false} className="btn btn-go mt-6">Try again</Link>
      </div>
    </main>
  )
}
