import { EMPTY_PROFILE } from '../src/lib/defaults.ts'
import type { Ctx } from '../src/lib/apply/answers.ts'
import type { Field, Profile } from '../src/lib/types.ts'

export const profile: Profile = {
  ...EMPTY_PROFILE, firstName: 'Test', lastName: 'Person', email: 'test@example.com', phoneCode: '+92', phone: '03001234567',
  city: 'Lahore', state: 'Punjab', country: 'Pakistan', linkedin: 'https://linkedin.com/in/test', github: 'https://github.com/test', portfolio: 'https://test.example',
  summary: 'I build web apps.', skills: ['React', 'Node.js'], workCountries: ['Pakistan'], openRegions: ['Pakistan', 'Asia'],
  languages: [{ name: 'English', level: 'Fluent' }, { name: 'Urdu', level: 'Native' }],
  experience: [{ title: 'Developer', company: 'Old Shop', start: '2025-08', end: '2025-09', description: '' }],
  education: [{ school: 'Test University', degree: 'Bachelor of Science', field: 'Software Engineering', start: '2024', end: '2028' }],
}
export const ctx = (more: Partial<Ctx> = {}): Ctx => ({ profile, company: 'Acme', role: 'Engineer', jobCountries: ['Germany'], saved: [], acceptTerms: true, sendCoverLetter: true, ...more })
export const field = (label: string, more: Partial<Field> = {}): Field => ({ id: '1', label, hint: '', type: 'text', options: [], required: true, name: '', ...more })
export const yn = (label: string, more: Partial<Field> = {}) => field(label, { type: 'select', options: ['Yes', 'No'], ...more })
