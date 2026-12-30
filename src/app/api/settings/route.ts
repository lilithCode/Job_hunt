import { all, getSettings, run, saveSettings } from '@/lib/db.ts'
import { browserPath } from '@/lib/apply/browser.ts'
import { ok } from '@/lib/http.ts'
import { FEEDS } from '@/lib/sources/feeds.ts'
import { PACE } from '@/lib/sources/index.ts'
import type { Ats, Settings } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'
const PAGES = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable' }

export function GET() {
  const { rapidApiKey, search: _, ...rest } = getSettings()
  const read = new Map(all<{ name: string }>('select * from sources').map((s) => [s.name, s]))
  const boards = new Map(all<{ ats: string; n: number }>('select ats, count(*) n from companies where missing = 0 group by 1').map((b) => [b.ats, b.n]))
  return ok({
    settings: rest, hasKey: !!rapidApiKey, browser: browserPath() || null,
    sources: [
      ...Object.entries(PAGES).map(([id, label]) => ({ id, label, home: '', every: PACE[id as Ats].every, companies: boards.get(id) || 0, ...read.get(id) })),
      ...FEEDS.map((f) => ({ id: f.id, label: f.label, home: f.home, every: f.every, ...read.get(f.id) })),
    ],
  })
}

const between = (n: unknown, min: number, max: number, old: number) => (Number.isFinite(Number(n)) ? Math.min(max, Math.max(min, Math.round(Number(n)))) : old)

export async function PUT(req: Request) {
  const b = (await req.json()) as Partial<Settings>, s = getSettings()
  saveSettings({
    dailyLimit: between(b.dailyLimit, 1, 1000, s.dailyLimit), perCompany: between(b.perCompany, 0, 20, s.perCompany),
    perCompanyDays: between(b.perCompanyDays, 1, 365, s.perCompanyDays), parallel: between(b.parallel, 1, 6, s.parallel),
    gapSeconds: between(b.gapSeconds, 3, 120, s.gapSeconds), acceptTerms: b.acceptTerms ?? s.acceptTerms, sendCoverLetter: b.sendCoverLetter ?? s.sendCoverLetter,
    offSources: b.offSources ?? s.offSources, rapidApiKey: typeof b.rapidApiKey === 'string' ? b.rapidApiKey.trim() : s.rapidApiKey,
  })
  // a new key should be used right away
  if (b.rapidApiKey) run(`delete from sources where name = 'jsearch'`)
  return ok()
}
