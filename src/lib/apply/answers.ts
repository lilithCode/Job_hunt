import { COUNTRIES, countriesIn } from '../countries.ts'
import { norm } from '../text.ts'
import type { Field, Profile } from '../types.ts'

export type Saved = { key: string; label: string; options: string[]; answer: string }
export type Ctx = {
  profile: Profile
  company: string
  role: string
  // countries named in the job's location
  jobCountries: string[]
  saved: Saved[]
  acceptTerms: boolean
  sendCoverLetter: boolean
}
export type Value = string | string[] | true
export type Outcome =
  | { kind: 'fill'; value: Value; from: 'profile' | 'saved' | 'document' }
  | { kind: 'skip' }
  | { kind: 'ask' }

const ASK: Outcome = { kind: 'ask' }
const CHOICE = ['select', 'combo', 'radio', 'yesno', 'checks']
const isChoice = (f: Field) => CHOICE.includes(f.type) && f.options.length > 0

// the company name is swapped out so one saved answer works for every company
export function cleanLabel(label: string, company: string) {
  let s = label.replace(/[*✱]/g, ' ').replace(/\((optional|required)\)/gi, ' ')
  const name = company.replace(/\b(inc|llc|ltd|gmbh|corp)\b\.?/gi, '').trim()
  if (name.length > 1) s = s.replace(new RegExp(`\\b${name.replace(/[^\w\s]/g, '\\$&')}\\b`, 'gi'), 'the company')
  return s.replace(/\s+/g, ' ').trim()
}

export function questionKey(f: Field, company: string) {
  const opts = isChoice(f) ? (f.options.length > 15 ? 'list' : f.options.map(norm).sort().join('/')) : f.type === 'checkbox' ? 'tick' : 'text'
  return `${norm(cleanLabel(f.label, company))}|${opts}`
}

// finds the one option that means `want`. Two possible options count as no match
export function pick(options: string[], want: string): string | null {
  const w = norm(want)
  if (!w) return null
  const exact = options.filter((o) => norm(o) === w)
  if (exact.length) return exact[0]
  const starts = options.filter((o) => norm(o).startsWith(w + ' '))
  if (starts.length === 1) return starts[0]
  if (w === 'yes' || w === 'no') return null
  const has = options.filter((o) => ` ${norm(o)} `.includes(` ${w} `))
  return has.length === 1 ? has[0] : null
}
const firstMatch = (options: string[], tests: RegExp[]) => {
  for (const t of tests) { const hit = options.find((o) => t.test(o)); if (hit) return hit }
  return null
}

export const fillTemplate = (text: string, c: Ctx) =>
  text
    .replaceAll('{company}', c.company || 'hiring').replaceAll('{role}', c.role)
    .replaceAll('{name}', `${c.profile.firstName} ${c.profile.lastName}`.trim())
    .replaceAll('{summary}', c.profile.summary).replaceAll('{skills}', c.profile.skills.slice(0, 6).join(', '))
    .replaceAll('{portfolio}', c.profile.portfolio || c.profile.linkedin).trim()

const DECLINE = [/decline|prefer not|rather not|choose not|(do not|don'?t) (wish|want)|not to (say|answer|disclose|identify)/i]
const AGREE = [/^(yes|i agree|agree|i consent|i acknowledge|acknowledge|accept|i accept|i understand|i confirm|confirm)/i]

export function resolve(f: Field, c: Ctx): Outcome {
  const p = c.profile
  const label = cleanLabel(f.label, c.company)
  const l = norm(label)
  const whole = `${l} ${norm(f.hint)}`
  const short = l.split(' ').length <= 7
  const choice = isChoice(f)
  const yesNo = choice && f.options.length <= 4 && f.options.some((o) => /^yes\b/i.test(o)) && f.options.some((o) => /^no\b/i.test(o))

  const saved = fromSaved(f, c)
  if (saved !== null) return { kind: 'fill', value: saved, from: 'saved' }

  const none: Outcome = f.required ? ASK : { kind: 'skip' }
  // a profile value, matched to the form's own options when it has them
  const give = (value: string): Outcome => {
    if (!value) return none
    if (!choice) return { kind: 'fill', value, from: 'profile' }
    const o = pick(f.options, value)
    return o ? { kind: 'fill', value: f.type === 'checks' ? [o] : o, from: 'profile' } : none
  }
  const giveYesNo = (yes: boolean) => (yesNo ? give(yes ? 'yes' : 'no') : none)

  if (f.type === 'file') {
    if (/cover letter/.test(l)) return f.required ? { kind: 'fill', value: 'letter', from: 'document' } : { kind: 'skip' }
    if (/resume|curriculum|\bcv\b/.test(l) || (f.required && /^(file|attachment|upload|document)/.test(l))) return { kind: 'fill', value: 'resume', from: 'document' }
    return none
  }

  // ticking a box or picking "I agree" for privacy notices and similar
  const legal = /privacy|consent|acknowledg|terms|gdpr|data (processing|protection)|certify|accurate|true and (correct|complete)|i agree|i have read/.test(whole)
  // these are real promises, so a person has to answer them
  const promise = /\bai\b|artificial|gpt|llm|automat|bot\b|relocat|on site|onsite|office|arbitration|compete|background check|drug|salary|sponsor|visa|authori[sz]/.test(whole)
  if (f.type === 'checkbox') {
    if (!f.required) return { kind: 'skip' }
    return legal && !promise && c.acceptTerms ? { kind: 'fill', value: true, from: 'profile' } : ASK
  }
  if (choice && legal && !promise) {
    const o = c.acceptTerms && f.required ? firstMatch(f.options, AGREE) : null
    if (o) return { kind: 'fill', value: f.type === 'checks' ? [o] : o, from: 'profile' }
    return none
  }

  // personal background: use what the profile says, otherwise "prefer not to say"
  const about: [RegExp, string][] = [
    [/\bgender\b|\bsex\b/, p.gender], [/\brace\b|ethnic|hispanic|latin/, p.race], [/veteran|military/, p.veteran], [/disab/, p.disability],
    [/sexual orientation|transgender|lgbt|pronoun|age (range|group)/, ''],
  ]
  for (const [re, value] of about) {
    if (!re.test(l)) continue
    const mine = value && choice ? pick(f.options, value) : value
    if (mine) return { kind: 'fill', value: f.type === 'checks' ? [mine] : mine, from: 'profile' }
    const no = choice && f.required ? firstMatch(f.options, DECLINE) : null
    return no ? { kind: 'fill', value: f.type === 'checks' ? [no] : no, from: 'profile' } : none
  }

  // visa and work permit questions
  const wantsHere = /(country|location|place) (where|in which|that) you(?! (are |re )?appl)|current (country|location)|where you (live|reside|are)/.test(whole)
  const named = countriesIn(label).filter((x) => x !== c.company)
  const places = named.length ? named : wantsHere && p.country ? [p.country] : c.jobCountries
  const canWork = places.length && p.workCountries.length ? places.every((x) => p.workCountries.includes(x)) : null
  const withoutSponsor = /without (the )?(need (for|of) )?(any )?(visa |employer |company )?sponsor/.test(whole)
  const authorised = /(authori[sz]ed|legally (able|allowed|permitted|eligible|entitled)|eligible|entitled|permitted|right) to (legally )?work|work (permit|authori[sz]ation)|authori[sz]ation to work/.test(whole)
  if (/sponsor|visa/.test(whole) && !withoutSponsor && !(authorised && !/require|need/.test(whole))) return canWork === null ? none : giveYesNo(!canWork)
  if (authorised || withoutSponsor) return canWork === null ? none : giveYesNo(canWork)

  // "Are you based in Germany?"
  if (yesNo && /\b(are|do|will) you\b.*\b(based|located|reside|residing|live|living|resident)\b/.test(l) && !/relocat|commut|on site|onsite|office|hybrid/.test(whole)) {
    if (named.length && p.country) return giveYesNo(named.includes(p.country))
    return none
  }
  if (yesNo && /relocat/.test(l)) return p.relocate ? giveYesNo(p.relocate === 'yes') : none
  // the only past employers are the ones in the profile
  if (yesNo && /(previously|ever|currently|formerly|former|past).*(work|employ)/.test(l) && /the company\b/.test(l) && !/appl|interview|relat|contract with/.test(l)) {
    return giveYesNo(p.experience.some((x) => norm(x.company) === norm(c.company)))
  }
  if (yesNo) return none

  if (/how did you (hear|find|learn|come)|where did you (hear|find|learn)|^source$|hear about (us|the company)/.test(l)) {
    if (!choice) return { kind: 'fill', value: 'Job board', from: 'profile' }
    const o = firstMatch(f.options, [/job ?board/i, /online job|job (site|search|posting)/i, /careers? (page|site)|company (web ?)?site/i, /web ?site|internet|online|web search/i, /^other/i])
    return o ? { kind: 'fill', value: f.type === 'checks' ? [o] : o, from: 'profile' } : none
  }

  if (f.type === 'email' || (short && /\be ?mail\b/.test(l))) return give(p.email)
  if (/^(legal |given )?(first|given) name|^forename/.test(l)) return give(p.firstName)
  if (/^(legal )?(last|family) name|^surname/.test(l)) return give(p.lastName)
  if (/preferred (first )?name|nickname|^(what|which) name (do|would|should)/.test(l)) return give(p.preferredName || p.firstName)
  if (/^(what is )?(your |candidate |applicant )?(full |legal )*name( as.*)?$/.test(l)) return give(`${p.firstName} ${p.lastName}`.trim())

  const phone = p.phone ? `${p.phoneCode}${p.phone.replace(/\D/g, '').replace(/^0/, '')}` : ''
  if (choice && /^country( code)?$|dial(ling)? code|phone code|country code/.test(l)) {
    return give(p.country) // options look like "Pakistan +92"
  }
  if (f.type === 'tel' || (short && !choice && /\b(phone|mobile|cell|whatsapp|contact number)\b/.test(l))) return give(phone)

  if (!choice && (short || f.type === 'url')) {
    if (/linked ?in/.test(l)) return give(p.linkedin)
    if (/git ?hub/.test(l)) return give(p.github)
    if (/^portfolio/.test(l)) return give(p.portfolio)
    if (/twitter|\bx\b|dribbble|behance|kaggle|scholar|leetcode|instagram|facebook|stack ?overflow|medium|other/.test(l)) return none
    if (/portfolio|website|personal (site|page|url)|work samples?|\burl\b/.test(l)) return give(p.portfolio)
  }

  if ((short && /\bcountry\b/.test(l)) || /^(what|which|in which) country (do|are|will) you\b.*\b(based|live|reside|work from|located)/.test(l)) return give(p.country)
  if (/country/.test(whole) && /^location$/.test(l)) return give(p.country)
  if (/^(current |your |home )?(city|location|town)\b|location city|^where are you (currently |presently )?(based|located|living)|city (and )?(state|country)|city of residence/.test(l)) {
    if (choice) return give(p.city) .kind === 'fill' ? give(p.city) : give(p.country)
    return give([p.city, p.country].filter(Boolean).join(', '))
  }
  if (short && !choice) {
    if (/\b(state|province)\b/.test(l)) return give(p.state)
    if (/\b(zip|postal|postcode)\b/.test(l)) return give(p.postalCode)
    if (/\b(street|address)\b/.test(l)) return give(p.street)
  }

  if (/salary|compensation|pay (expectation|range|rate)|rate expectation|expected (pay|rate|ctc)|hourly rate/.test(l)) {
    // 600 a month is not 600 an hour, so a different period is left to the person
    const period = (s: string) => (/hour/i.test(s) ? 'hour' : /month/i.test(s) ? 'month' : /annual|year|per annum/i.test(s) ? 'year' : '')
    const asked = period(whole), mine = period(p.salary)
    if (asked && mine ? asked !== mine : f.type === 'number' && mine && mine !== 'year') return none
    if (f.type === 'number') return give(p.salary.replace(/[^\d.]/g, ''))
    return give(p.salary)
  }
  if (/notice period/.test(l)) return give(p.noticePeriod)
  if (/(when|earliest|how soon).*(start|available|join|begin)|start date|^availability/.test(l) && !/graduat|school|degree/.test(l)) {
    return f.type === 'date' && !/^\d{4}-\d\d-\d\d$/.test(p.startDate) ? none : give(p.startDate)
  }
  if (/years/.test(l) && /(total|overall|professional|work) (\w+ )?experience/.test(l)) return give(p.yearsExperience)

  const job = p.experience[0]
  if (short && job && /\b(company|employer|organi[sz]ation)\b/.test(l) && /current|recent|^company|^employer/.test(l)) {
    return /present|current/i.test(job.end) || /recent|last/.test(l) || f.required ? give(job.company) : none
  }
  if (short && job && /(current|recent).*(title|role|position)|^(job )?title$/.test(l)) return give(job.title)

  const school = p.education[0]
  if (school && short) {
    if (/\b(school|university|college|institution)\b/.test(l)) return give(school.school)
    if (/discipline|major|field of study|area of study/.test(l)) return give(school.field)
    if (/\bdegree\b|level of education|education level/.test(l)) {
      const o = choice && /bachelor/i.test(school.degree) ? firstMatch(f.options, [/^bachelor/i, /bachelor/i]) : null
      return o ? { kind: 'fill', value: o, from: 'profile' } : give(school.degree)
    }
    if (/graduat/.test(l) && !choice && f.type !== 'date') return give(school.end)
  }

  if (f.type === 'checks' && /language/.test(l) && !/programming|coding/.test(l)) {
    const mine = f.options.filter((o) => p.languages.some((x) => norm(o).includes(norm(x.name))))
    if (mine.length) return { kind: 'fill', value: mine, from: 'profile' }
  }
  if (choice && /english/.test(l)) {
    const level = p.languages.find((x) => /english/i.test(x.name))?.level
    return level ? give(level) : none
  }

  if (!choice && /cover letter|letter of motivation/.test(l)) {
    return (c.sendCoverLetter || f.required) && p.coverLetter ? { kind: 'fill', value: fillTemplate(p.coverLetter, c), from: 'profile' } : none
  }
  if (!choice && /^(summary|bio|about you|about me|professional summary)$|tell us about yourself|introduce yourself/.test(l)) return give(p.summary)
  if (!choice && short && /^headline/.test(l)) return give(p.headline)
  return none
}

function fromSaved(f: Field, c: Ctx): Value | null {
  const key = questionKey(f, c.company), label = key.slice(0, key.lastIndexOf('|') + 1)
  const same = c.saved.find((s) => s.key === key) || c.saved.find((s) => s.key.startsWith(label))
  if (!same) return null
  if (f.type === 'checkbox') return same.answer === 'yes' ? true : null
  if (f.type === 'checks') {
    let want: string[]
    try { want = [JSON.parse(same.answer)].flat().map(String) } catch { want = [same.answer] }
    const got = want.map((w) => pick(f.options, w)).filter((x): x is string => !!x)
    return got.length ? got : null
  }
  if (isChoice(f)) return pick(f.options, same.answer)
  return fillTemplate(same.answer, c)
}

export { COUNTRIES }
