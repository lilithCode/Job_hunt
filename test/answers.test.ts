import test from 'node:test'
import assert from 'node:assert/strict'
import { pick, questionKey, resolve } from '../src/lib/apply/answers.ts'
import { ctx, field, profile, yn } from './profile.ts'

const value = (r: ReturnType<typeof resolve>) => (r.kind === 'fill' ? r.value : r.kind)

test('basic details', () => {
  const c = ctx()
  for (const [label, want] of [
    ['First Name*', 'Test'], ['Last Name', 'Person'], ['Full name✱', 'Test Person'], ['Name', 'Test Person'], ['Preferred First Name', 'Test'],
    ['Email', 'test@example.com'], ['Phone', '+923001234567'], ['Location (City)', 'Lahore, Pakistan'], ['Current location', 'Lahore, Pakistan'],
    ['LinkedIn Profile', profile.linkedin], ['GitHub URL', profile.github], ['Website', profile.portfolio], ['School', 'Test University'],
    ['What is your Legal Name?', 'Test Person'], ['Portfolio / Other URL', profile.portfolio], ['Which country do you intend to work from?', 'Pakistan'],
  ]) assert.equal(value(resolve(field(label), c)), want, label)
})

test('visa and work permit answers follow the country', () => {
  const c = ctx()
  for (const [label, want] of [
    ['Are you legally authorized to work in Germany?', 'No'], ['Are you authorized to work in Pakistan?', 'Yes'],
    ['Are you authorized to work in the U.S. without sponsorship?', 'No'],
    ['Will you now or in the future require visa sponsorship?', 'Yes'], ['Will you require sponsorship to work in Pakistan?', 'No'],
    ['Do you have the right to work in the country where you currently live?', 'Yes'],
    ['Are you legally authorized to work in the country in which you are applying?', 'No'],
    ['Do you have authorization to work for any employer in the US?', 'No'], ['Are you currently based in Germany?', 'No'], ['Do you live in Pakistan?', 'Yes'],
  ]) assert.equal(value(resolve(yn(label), c)), want, label)
  // no country anywhere, so it must ask
  assert.equal(resolve(yn('Are you legally authorized to work?'), ctx({ jobCountries: [] })).kind, 'ask')
  assert.equal(resolve(yn('Will you require sponsorship?'), ctx({ profile: { ...profile, workCountries: [] } })).kind, 'ask')
})

test('a monthly salary is not given as an hourly rate', () => {
  const c = ctx({ profile: { ...profile, salary: 'USD 900 per month' } }), kind = (l: string, type: 'text' | 'number' = 'text') => resolve(field(l, { type }), c)
  assert.equal(kind("What's your expected hourly rate in USD?").kind, 'ask')
  assert.equal(kind('Expected annual salary', 'number').kind, 'ask')
  assert.equal(kind('Salary expectation', 'number').kind, 'ask')
  assert.deepEqual(kind('What are your salary expectations?'), { kind: 'fill', value: 'USD 900 per month', from: 'profile' })
  assert.deepEqual(kind('Expected monthly salary', 'number'), { kind: 'fill', value: '900', from: 'profile' })
})

test('never guesses', () => {
  const c = ctx()
  for (const f of [
    field('Why do you want to work here?', { type: 'textarea' }), field('What are your salary expectations?'), field('How many years of experience do you have with React?'),
    yn('Do you have experience with Kubernetes?'), yn('Are you willing to relocate?'), yn('Are you at least 18 years old?'), yn('Are you subject to a non-compete agreement?'),
    field('I confirm I did not use AI to write this application', { type: 'checkbox' }), yn('Are you willing to work from the Berlin office 3 days a week?'),
    field('What is your notice period?'), yn('Have you previously applied to Acme?'), yn('Is the university you are currently attending located in Pakistan?'),
  ]) assert.equal(resolve(f, c).kind, 'ask', f.label)
  assert.equal(resolve(field('What are your salary expectations?', { required: false }), c).kind, 'skip')
})

test('past employers come from the profile', () => {
  assert.equal(value(resolve(yn('Have you previously worked at Acme?'), ctx())), 'No')
  assert.equal(value(resolve(yn('Have you previously worked at Old Shop?'), ctx({ company: 'Old Shop' }))), 'Yes')
})

test('personal background is declined unless the profile says otherwise', () => {
  const f = field('Gender', { type: 'select', options: ['Male', 'Female', 'Decline To Self Identify'] })
  assert.equal(value(resolve(f, ctx())), 'Decline To Self Identify')
  assert.equal(value(resolve({ ...f, required: false }, ctx())), 'skip')
  assert.equal(value(resolve(f, ctx({ profile: { ...profile, gender: 'Female' } }))), 'Female')
})

test('privacy boxes follow the setting, marketing boxes stay empty', () => {
  const f = field('I agree to the Privacy Policy', { type: 'checkbox' })
  assert.equal(value(resolve(f, ctx())), true)
  assert.equal(resolve(f, ctx({ acceptTerms: false })).kind, 'ask')
  assert.equal(resolve(field('Send me news by email', { type: 'checkbox', required: false }), ctx()).kind, 'skip')
})

test('a saved answer works for every company and fills its name', () => {
  const asked = field('Why do you want to work at Acme?', { type: 'textarea' })
  const saved = [{ key: questionKey(asked, 'Acme'), label: '', options: [], answer: 'I like what {company} builds.' }]
  const r = resolve(field('Why do you want to work at Globex?', { type: 'textarea' }), ctx({ company: 'Globex', saved }))
  assert.equal(value(r), 'I like what Globex builds.')
})

test('a saved answer is not forced onto different options', () => {
  const f = yn('Do you know React?')
  const saved = [{ key: questionKey(f, 'Acme'), label: '', options: [], answer: 'Yes' }]
  assert.equal(value(resolve(f, ctx({ saved }))), 'Yes')
  assert.equal(resolve({ ...f, options: ['Beginner', 'Expert'] }, ctx({ saved })).kind, 'ask')
})

test('pick refuses when two options could be right', () => {
  assert.equal(pick(['Yes, I am a citizen', 'Yes, with a visa', 'No'], 'yes'), null)
  assert.equal(pick(['Yes, I am', 'No, I am not'], 'yes'), 'Yes, I am')
  assert.equal(pick(['India +91', 'Pakistan +92'], 'Pakistan'), 'Pakistan +92')
})
