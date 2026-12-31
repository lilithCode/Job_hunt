import { turnAuto } from '@/lib/auto.ts'
import { all, asNobody, getSettings, run, saveServerKey, saveSettings, serverKey } from '@/lib/db.ts'
import { browserPath } from '@/lib/apply/browser.ts'
import { bad, ok } from '@/lib/http.ts'
import { mine } from '@/lib/session.ts'
import { FEEDS } from '@/lib/sources/feeds.ts'
import { PACE } from '@/lib/sources/index.ts'
import { report, setGuard } from '@/lib/usage.ts'
import type { Ats, Settings } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'
const PAGES = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable' }

export const GET = mine((_, me) => {
  const { rapidApiKey: _key, search: _search, ...rest } = getSettings()
  const read = new Map(all<{ name: string }>('select * from sources').map((s) => [s.name, s]))
  const boards = new Map(all<{ ats: string; n: number }>('select ats, count(*) n from companies where missing = 0 group by 1').map((b) => [b.ats, b.n]))
  return ok({
    settings: { ...rest, dailyLimit: Math.min(rest.dailyLimit, me.daily_max) }, dailyMax: me.daily_max, owner: !!me.owner, email: me.email, hasKey: !!serverKey(), browser: browserPath() || null,
    limits: me.owner && process.env.JOB_HUNT_SERVER ? report() : null,
    sources: [
      ...Object.entries(PAGES).map(([id, label]) => ({ id, label, home: '', every: PACE[id as Ats].every, companies: boards.get(id) || 0, ...read.get(id) })),
      ...FEEDS.map((f) => ({ id: f.id, label: f.label, home: f.home, every: f.every, ...read.get(f.id) })),
    ],
  })
})

const between = (n: unknown, min: number, max: number, old: number) => (Number.isFinite(Number(n)) ? Math.min(max, Math.max(min, Math.round(Number(n)))) : old)

export const PUT = mine(async (req, me) => {
  const b = (await req.json()) as Partial<Settings> & { guard?: boolean }
  if (me.owner && typeof b.guard === 'boolean') setGuard(b.guard)
  if (typeof b.autoApply === 'boolean') {
    const problem = turnAuto(b.autoApply)
    if (problem) return bad(problem)
  }
  const s = getSettings()
  saveSettings({
    dailyLimit: between(b.dailyLimit, 1, me.daily_max, s.dailyLimit), perCompany: between(b.perCompany, 0, 20, s.perCompany),
    perCompanyDays: between(b.perCompanyDays, 1, 365, s.perCompanyDays), acceptTerms: b.acceptTerms ?? s.acceptTerms, sendCoverLetter: b.sendCoverLetter ?? s.sendCoverLetter,
    offSources: b.offSources ?? s.offSources,
  })
  // a new key should be used right away
  if (me.owner && typeof b.rapidApiKey === 'string') {
    saveServerKey(b.rapidApiKey.trim())
    asNobody(() => run(`delete from sources where name = 'jsearch'`))
  }
  return ok()
})
