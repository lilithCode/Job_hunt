export type Ats = 'greenhouse' | 'lever' | 'ashby' | 'workable'

export type Profile = {
  firstName: string
  lastName: string
  preferredName: string
  email: string
  phoneCode: string
  phone: string
  street: string
  city: string
  state: string
  country: string
  postalCode: string
  headline: string
  summary: string
  linkedin: string
  github: string
  portfolio: string
  yearsExperience: string
  salary: string
  noticePeriod: string
  startDate: string
  relocate: '' | 'yes' | 'no'
  // countries where the person can work without a visa
  workCountries: string[]
  // places in a job's location that count as open to them
  openRegions: string[]
  gender: string
  race: string
  veteran: string
  disability: string
  skills: string[]
  languages: { name: string; level: string }[]
  experience: { title: string; company: string; start: string; end: string; description: string }[]
  projects: { name: string; url: string; description: string }[]
  education: { school: string; degree: string; field: string; start: string; end: string }[]
  coverLetter: string
}

export type Doc = {
  id: number
  kind: 'resume' | 'certificate' | 'other'
  title: string
  issuer: string
  issued: string
  link: string
  filename: string
  mime: string
  size: number
  is_default: number
  created_at: number
}

export type Level = 'intern' | 'junior' | 'mid' | 'senior'
export type RegionFit = 'open' | 'unclear' | 'closed'

export type Job = {
  id: number
  source: string
  source_id: string
  dupe_key: string
  title: string
  company: string
  location: string
  remote: number
  url: string
  apply_url: string
  ats: Ats | ''
  publisher: string
  description: string
  salary: string
  posted_at: number
  date_only: number
  first_seen_at: number
  roles: string
  level: Level
  min_years: number | null
  closed: number
  closed_at?: number
  looked_at: number
  // a job board post that is the same job as this company post
  same_as: number | null
}

export type RawJob = {
  source: string
  sourceId: string
  title: string
  company: string
  location: string
  remote: boolean
  url: string
  applyUrl?: string
  ats?: Ats | ''
  publisher?: string
  description?: string
  salary?: string
  postedAt: number
  dateOnly?: boolean
}

export type Search = {
  roles: string[]
  keywords: string[]
  // minutes, 0 means any time
  within: number
  levels: Level[]
  maxYears: number | null
  remoteOnly: boolean
  includeClosedRegions: boolean
  onsiteCities: string[]
}

export type Settings = {
  dailyLimit: number
  // 0 means no limit
  perCompany: number
  perCompanyDays: number
  acceptTerms: boolean
  sendCoverLetter: boolean
  paused: boolean
  // sends new matches without asking
  autoApply: boolean
  rapidApiKey: string
  offSources: string[]
  search: Search
}

export type FieldType =
  | 'text' | 'email' | 'tel' | 'url' | 'number' | 'date' | 'textarea'
  | 'select' | 'combo' | 'radio' | 'yesno' | 'checks' | 'checkbox' | 'file'

export type Field = {
  id: string
  label: string
  hint: string
  type: FieldType
  options: string[]
  required: boolean
  name: string
}

export type Missing = { key: string; label: string; hint: string; type: FieldType; options: string[] }

export type AppStatus = 'queued' | 'running' | 'applied' | 'needs_answers' | 'needs_you' | 'failed' | 'skipped'

// where a sent application is now
export type Stage = 'applied' | 'received' | 'todo' | 'interview' | 'offer' | 'rejected'
export type Mail = { id: string; from: string; name: string; subject: string; text: string; at: number }

// something that happened after applying. Without a mail_id the person set it
export type AppEvent = {
  id: number
  app_id: number | null
  kind: Stage | 'ignored'
  at: number
  added_at: number
  sender: string
  subject: string
  quote: string
  mail_id: string | null
  maybe: string
}

export type Application = {
  id: number
  job_id: number
  status: AppStatus
  step: string
  reason: string
  missing: string
  sent: string
  shot: string
  assist: number
  attempts: number
  created_at: number
  updated_at: number
  applied_at: number | null
  confirmed: number
}
