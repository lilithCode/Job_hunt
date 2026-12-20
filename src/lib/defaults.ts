import type { Profile, Settings } from './types.ts'

export const DEFAULT_LETTER = `Hi {company} team,

I'm applying for the {role} role. {summary}

My strongest skills are {skills}. You can see my work at {portfolio}.

Thank you for your time. I'd be happy to talk.

{name}`

export const EMPTY_PROFILE: Profile = {
  firstName: '', lastName: '', preferredName: '', email: '', phoneCode: '', phone: '',
  street: '', city: '', state: '', country: '', postalCode: '',
  headline: '', summary: '', linkedin: '', github: '', portfolio: '',
  yearsExperience: '', salary: '', noticePeriod: '', startDate: '', relocate: '',
  workCountries: [], openRegions: [],
  gender: '', race: '', veteran: '', disability: '',
  skills: [], languages: [], experience: [], projects: [], education: [],
  coverLetter: DEFAULT_LETTER,
}

export const DEFAULT_SETTINGS: Settings = {
  dailyLimit: 600,
  perCompany: 2,
  perCompanyDays: 90,
  parallel: 3,
  gapSeconds: 8,
  acceptTerms: true,
  sendCoverLetter: true,
  paused: false,
  rapidApiKey: '',
  offSources: [],
  search: {
    roles: ['software', 'fullstack', 'frontend'],
    keywords: [],
    within: 1440,
    levels: ['intern', 'junior', 'mid'],
    maxYears: 2,
    remoteOnly: true,
    includeClosedRegions: true,
    autoOnly: false,
  },
}
