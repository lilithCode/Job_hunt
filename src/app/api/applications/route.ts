import { all, get, getSettings, run, saveSettings } from '@/lib/db.ts'
import { bad, ok } from '@/lib/http.ts'
import { blocksTools, isOffLimits } from '@/lib/ats.ts'
import { appliedToday, setApp } from '@/lib/queue.ts'
import type { Application } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'

export function GET() {
  const s = getSettings()
  return ok({
    paused: s.paused, today: appliedToday(), dailyLimit: s.dailyLimit,
    list: all<{ url: string; apply_url: string }>(`select a.*, j.title, j.company, j.location, j.url, j.apply_url, j.ats, j.source, j.publisher, j.posted_at
               from applications a join jobs j on j.id = a.job_id order by a.updated_at desc`).map((r) => ({ ...r, outside: isOffLimits(r.apply_url || r.url) || blocksTools(r.apply_url || r.url) })),
  })
}

export async function POST(req: Request) {
  const { action, ids = [] } = (await req.json()) as { action: string; ids?: number[] }
  if (action === 'pause' || action === 'resume') saveSettings({ paused: action === 'pause' })
  // Undo: only jobs that have not started yet
  else if (action === 'cancel') return ok({ removed: Number(run(`delete from applications where status = 'queued' ${ids.length ? `and job_id in (${ids.map(() => '?').join(',')})` : ''}`, ...ids).changes) })
  else for (const id of ids) {
    const a = get<Application>('select * from applications where id = ?', id)
    if (!a || a.status === 'running') continue
    if (action === 'retry') setApp(id, { status: 'queued', reason: '', step: '', missing: '[]', attempts: 0 })
    else if (action === 'applied') setApp(id, { status: 'applied', reason: '', step: '', missing: '[]', applied_at: Date.now() })
    else if (action === 'remove') run('delete from applications where id = ?', id)
    else return bad('Unknown action.')
  }
  return ok()
}
