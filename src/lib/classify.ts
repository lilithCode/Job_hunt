import type { Level, RegionFit } from './types.ts'

// works for Portuguese, Spanish and German titles too, so "Sênior" counts as senior
export function levelOf(title: string): Level {
  const t = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  if (/\b(intern|internship|trainee|apprentice(ship)?|working student|co-?op|estagio|estagiari[oa]|pasante|practicante|praktikant(in)?|werkstudent(in)?)\b/i.test(t)) return 'intern'
  if (/\b(senior|sr|staff|principal|lead|head|director|manager|vp|vice president|architect|distinguished|fellow|chief|expert|l[5-9]|iii|iv|gerente|coordenador(a)?|coordinador(a)?|lider|jefe|leiter(in)?)\b\.?/i.test(t)) return 'senior'
  if (/\b(junior|jr|entry[\s-]?level|graduate|new grad|early career|associate|fresher|l[123])\b\.?/i.test(t)) return 'junior'
  return 'mid'
}

// the smallest "N years of experience" a post asks for
export function minYears(text: string): number | null {
  let best: number | null = null
  const re = /\b(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|\u2013|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)\b([^.\n]{0,80})/gi
  for (const m of text.matchAll(re)) {
    const n = Number(m[1])
    const before = text.slice(Math.max(0, m.index - 40), m.index)
    const about = /experience|expertise|working|building|developing|background|hands-on|professional|engineering|programming|industry/i
    if (n > 20 || !about.test(m[2] + before) || /\b(last|past|founded|over the|for the|more than \$)\b/i.test(before.slice(-14))) continue
    if (best === null || n < best) best = n
  }
  return best
}

const ANYWHERE = /\b(world ?wide|anywhere|global(ly)?|any ?location|all countries|no location)\b/i
const FILLER = /\b(remote(ly)?|fully|100%|only|first|friendly|hybrid|on-?site|in-?office|office|home|based|work|from|distributed|flexible|multiple|locations?|various|n\/a|ok|eligible|world|or|and|the|in)\b/gi

// can someone who only counts `regions` as home take this job?
export function regionFit(location: string, regions: string[]): RegionFit {
  if (regions.some((r) => r && new RegExp(`\\b${r.replace(/[^\w\s]/g, '\\$&')}\\b`, 'i').test(location))) return 'open'
  const rest = location.replace(ANYWHERE, '').replace(FILLER, '').replace(/[^a-z0-9]/gi, '')
  // "Anywhere in the US" still names a place, so it stays closed
  if (rest) return 'closed'
  return ANYWHERE.test(location) ? 'open' : 'unclear'
}
